// SharpImageProcessor + MediaService on a real LocalMediaStore (spec 07 §4.1, §8).
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createPackRegistry,
  createServices,
  DEFAULT_MEDIA_LIMITS,
  type ImageSpec,
  MediaService,
} from "@core/domain";
import { InMemoryUnitOfWork } from "@core/domain/testing";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalMediaStore, SharpImageProcessor } from "../src/index.ts";

const spec: ImageSpec = {
  sniffed: "image/jpeg",
  widths: [480, 1200, 1600],
  maxInputPixels: DEFAULT_MEDIA_LIMITS.maxInputPixels,
  minEdge: DEFAULT_MEDIA_LIMITS.minEdge,
};
const processor = new SharpImageProcessor();

/** A photo-like JPEG with EXIF (GPS, camera) and an orientation tag. */
async function jpeg(width: number, height: number, orientation?: number): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg width="${width}" height="${height}"><rect x="0" y="0" width="${Math.round(width / 3)}" height="${height}" fill="#204060"/></svg>`,
        ),
      },
    ])
    .jpeg({ quality: 90 })
    .withMetadata(orientation ? { orientation } : {})
    .withExifMerge({
      IFD0: { Make: "SecretCam", Model: "X100" },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "51/1 30/1 0/1",
        GPSLongitudeRef: "W",
        GPSLongitude: "0/1 7/1 0/1",
      },
    })
    .toBuffer();
  return new Uint8Array(buf);
}

/**
 * A decompression bomb: a real 9000 × 9000 PNG (81 MP, 3.4 GB of RGBA once decoded) that compresses to
 * ~250 KB, well under the 4 MB body limit.
 */
let bomb: Uint8Array | undefined;
async function pngBomb(): Promise<Uint8Array> {
  bomb ??= new Uint8Array(
    await sharp({ create: { width: 9000, height: 9000, channels: 3, background: "#fff" } })
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );
  return bomb;
}

describe("SharpImageProcessor", () => {
  it("produces three WebP sizes at the requested widths with no metadata at all", async () => {
    const input = await jpeg(2400, 1600);
    expect((await sharp(input).metadata()).exif).toBeDefined(); // the fixture really has EXIF
    const r = await processor.process(input, spec);
    if (!r.ok) throw new Error(r.reason);
    expect(r.value.contentType).toBe("image/webp");
    expect(r.value.variants.map((v) => [v.width, v.height])).toEqual([
      [480, 320],
      [1200, 800],
      [1600, 1067],
    ]);
    for (const v of r.value.variants) {
      const meta = await sharp(v.bytes).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      const text = Buffer.from(v.bytes).toString("latin1");
      expect(text).not.toContain("SecretCam");
      expect(text).not.toContain("GPS");
    }
  });

  it("auto-rotates by EXIF orientation and never enlarges", async () => {
    const r = await processor.process(await jpeg(900, 600, 6), spec); // stored landscape, shown portrait
    if (!r.ok) throw new Error(r.reason);
    expect(r.value.variants.map((v) => [v.width, v.height])).toEqual([
      [480, 720],
      [600, 900],
      [600, 900],
    ]);
  });

  it("refuses a decompression bomb from its header, before decoding", async () => {
    const input = await pngBomb();
    expect(input.byteLength).toBeLessThan(4 * 1024 * 1024);
    const started = performance.now();
    expect(await processor.process(input, { ...spec, sniffed: "image/png" })).toEqual({
      ok: false,
      reason: "too_many_pixels",
    });
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("refuses tiny images and garbage behind valid magic bytes", async () => {
    expect(await processor.process(await jpeg(150, 400), spec)).toEqual({ ok: false, reason: "too_small" });
    const garbage = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)]);
    expect(await processor.process(garbage, spec)).toEqual({ ok: false, reason: "undecodable" });
    const gif = new Uint8Array(
      await sharp({ create: { width: 300, height: 300, channels: 3, background: "#fff" } })
        .gif()
        .toBuffer(),
    );
    expect(await processor.process(gif, spec)).toEqual({ ok: false, reason: "undecodable" });
  });

  it("refuses an image the decoder reads as another format than the sniffed one", async () => {
    const png = new Uint8Array(
      await sharp({ create: { width: 400, height: 300, channels: 3, background: "#fff" } })
        .png()
        .toBuffer(),
    );
    expect((await processor.process(png, { ...spec, sniffed: "image/png" })).ok).toBe(true);
    expect(await processor.process(png, { ...spec, sniffed: "image/jpeg" })).toEqual({
      ok: false,
      reason: "undecodable",
    });
  });
});

describe("MediaService with sharp and the local store", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "media-test-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function service() {
    const uow = new InMemoryUnitOfWork();
    const packs = createPackRegistry([]);
    const deps = { uow, packs, clock: { now: () => new Date() }, ids: { uuid: () => crypto.randomUUID() } };
    const services = createServices({ ...deps, appUrl: "https://app.test" });
    return new MediaService({
      ...deps,
      store: new LocalMediaStore(dir),
      processor,
      records: services.records,
    });
  }

  it("a real JPEG becomes three WebP files on disk; a PNG with wrong magic bytes is refused", async () => {
    const media = service();
    const up = await media.upload("user-1", await jpeg(2000, 1333));
    if (!up.ok) throw new Error(up.error.code);
    expect(up.value.width).toBe(1600);
    const files = await readdir(join(dir, "u", "user-1"), { recursive: true });
    expect(files.filter((f) => f.endsWith(".webp")).sort()).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/l\.webp$/),
        expect.stringMatching(/m\.webp$/),
        expect.stringMatching(/s\.webp$/),
      ]),
    );
    const opened = await media.open("user-1", up.value.id, "s");
    if (!opened.ok || opened.value.kind !== "bytes") throw new Error("expected bytes");
    expect((await sharp(opened.value.bytes).metadata()).width).toBe(480);

    const png = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#123" } })
      .png()
      .toBuffer();
    const wrongMagic = new Uint8Array(png);
    wrongMagic[1] = 0x51; // "\x89QNG"
    const r = await media.upload("user-1", wrongMagic);
    expect(r.ok ? null : r.error).toMatchObject({ code: "MEDIA_REJECTED", reason: "unsupported_type" });
    expect(await media.upload("user-1", await pngBomb())).toMatchObject({
      ok: false,
      error: { reason: "too_many_pixels" },
    });
  });
});
