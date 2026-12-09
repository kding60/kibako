// Test doubles for the media ports (spec 07): an in-memory object store and an image processor that
// never decodes anything. Used by domain and db service tests; the real adapters live in @core/media.
import type {
  ImageProcessor,
  ImageRejection,
  ImageSpec,
  MediaStore,
  ProcessedImage,
} from "../media/ports.ts";

export class InMemoryMediaStore implements MediaStore {
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  /** Keys whose `put` / `delete` throw (infrastructure failure). */
  readonly failPut = new Set<string>();
  readonly failDelete = new Set<string>();
  /** When set, `signedGetUrl` returns `${signedBase}/<key>` (R2-like); otherwise null (local-like). */
  signedBase: string | null = null;
  readonly calls: { op: "put" | "delete" | "sign" | "get"; key: string }[] = [];

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.calls.push({ op: "put", key });
    if (this.failPut.has(key)) throw new Error(`put failed: ${key}`);
    this.objects.set(key, { bytes: new Uint8Array(bytes), contentType });
  }

  async delete(key: string): Promise<void> {
    this.calls.push({ op: "delete", key });
    if (this.failDelete.has(key)) throw new Error(`delete failed: ${key}`);
    this.objects.delete(key);
  }

  async signedGetUrl(key: string, ttlSeconds: number): Promise<{ url: string; expiresAt: Date } | null> {
    this.calls.push({ op: "sign", key });
    if (this.signedBase === null) return null;
    return { url: `${this.signedBase}/${key}`, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    this.calls.push({ op: "get", key });
    const o = this.objects.get(key);
    return o ? { bytes: new Uint8Array(o.bytes), contentType: o.contentType } : null;
  }
}

/**
 * Pretends to decode: every variant is `bytesPerVariant` bytes (default 1000) at the requested
 * width, 2:3 aspect. `reject` makes the next calls fail with that reason.
 */
export class FakeImageProcessor implements ImageProcessor {
  reject: ImageRejection | null = null;
  bytesPerVariant = 1000;
  readonly specs: ImageSpec[] = [];

  async process(
    _bytes: Uint8Array,
    spec: ImageSpec,
  ): Promise<{ ok: true; value: ProcessedImage } | { ok: false; reason: ImageRejection }> {
    this.specs.push(spec);
    if (this.reject) return { ok: false, reason: this.reject };
    return {
      ok: true,
      value: {
        contentType: "image/webp",
        variants: spec.widths.map((width) => ({
          width,
          height: Math.round((width * 2) / 3),
          bytes: new Uint8Array(this.bytesPerVariant).fill(width % 251),
        })),
      },
    };
  }
}

/** Minimal byte strings that pass the magic-byte sniff (contents are not real images). */
export const FAKE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
export const FAKE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
