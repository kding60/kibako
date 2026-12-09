// MediaService + media rules in the record write path (spec 07). InMemory UoW + fake store/processor.
import { describe, expect, it } from "vitest";
import {
  type Actor,
  createPackRegistry,
  createServices,
  DEFAULT_MEDIA_LIMITS,
  MAX_UPLOAD_BYTES,
  MEDIA_WIDTHS,
  type MediaLimits,
  MediaService,
  photoValueSchema,
  type Result,
  sniffImageType,
  type TenantRepos,
  usageLevel,
} from "../../src/index.ts";
import {
  FAKE_JPEG,
  FAKE_PNG,
  FakeImageProcessor,
  fixedClock,
  InMemoryMediaStore,
  InMemoryUnitOfWork,
  sequentialIds,
} from "../../src/testing/index.ts";
import { samplePack, sampleSchema } from "../fixtures/sample-pack.ts";

const photoSchema = sampleSchema.extend({ photo: photoValueSchema.optional() });
const dishes = samplePack({
  type: "dishes",
  displayName: "Dishes",
  captureMode: "auto",
  schema: photoSchema,
});
const drafts = samplePack({
  type: "drafts",
  displayName: "Drafts",
  captureMode: "suggest",
  schema: photoSchema,
});

const user: Actor = { kind: "user", detail: "dashboard" };
const agent: Actor = { kind: "agent", detail: "claude-code" };
const ALICE = "user-alice";
const BOB = "user-bob";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function setup(limits: Partial<MediaLimits> = {}) {
  const clock = fixedClock("2026-03-01T10:00:00.000Z");
  const uow = new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") });
  const ids = sequentialIds("bb");
  const packs = createPackRegistry([dishes, drafts]);
  const services = createServices({ uow, packs, clock, ids, appUrl: "https://app.test" });
  const store = new InMemoryMediaStore();
  const processor = new FakeImageProcessor();
  const media = new MediaService({
    uow,
    packs,
    clock,
    ids,
    store,
    processor,
    records: services.records,
    limits,
  });
  const as = <T>(userId: string, fn: (r: TenantRepos) => Promise<T>) => uow.forTenant(userId, fn);
  return { clock, uow, services, store, processor, media, as };
}

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value;
}
function error<T, E>(r: Result<T, E>): E {
  if (r.ok) throw new Error(`expected an error, got ${JSON.stringify(r.value)}`);
  return r.error;
}

async function uploaded(t: ReturnType<typeof setup>, userId = ALICE) {
  return value(await t.media.upload(userId, FAKE_JPEG));
}

async function createDish(t: ReturnType<typeof setup>, src?: string, title = "Pad thai") {
  const data = src ? { title, photo: { src, alt: title } } : { title };
  return t.services.records.upsert(ALICE, user, { packType: "dishes", data });
}

describe("magic bytes", () => {
  it("accepts JPEG, PNG and WebP only", () => {
    expect(sniffImageType(FAKE_JPEG)).toBe("image/jpeg");
    expect(sniffImageType(FAKE_PNG)).toBe("image/png");
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56]);
    expect(sniffImageType(webp)).toBe("image/webp");
    const text = (s: string) => new TextEncoder().encode(s);
    for (const bad of [
      text("GIF89a......"),
      text("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      text("\u0000\u0000\u0000\u0018ftypheic"),
      text("RIFF1234WAVE"),
      new Uint8Array([0x89, 0x50, 0x4e, 0x58, 0x0d, 0x0a, 0x1a, 0x0a]), // a "PNG" with a wrong byte
      new Uint8Array([0xff, 0xd8]),
      new Uint8Array(),
    ]) {
      expect(sniffImageType(bad)).toBeUndefined();
    }
  });
});

describe("upload", () => {
  it("stores three WebP sizes under random per-user keys and reports usage", async () => {
    const t = setup();
    const m = await uploaded(t);
    expect(m.src).toBe(`/media/${m.id}`);
    expect(m.bytes).toBe(3000);
    expect(m.width).toBe(MEDIA_WIDTHS.l);
    expect(t.processor.specs[0]).toMatchObject({
      widths: [480, 1200, 1600],
      maxInputPixels: DEFAULT_MEDIA_LIMITS.maxInputPixels,
      minEdge: DEFAULT_MEDIA_LIMITS.minEdge,
    });
    const keys = [...t.store.objects.keys()];
    expect(keys).toHaveLength(3);
    for (const k of keys) expect(k).toMatch(/^u\/user-alice\/[0-9a-f-]{36}\/[sml]\.webp$/);
    // The key token is not the public media id.
    expect(keys.some((k) => k.includes(m.id))).toBe(false);
    const row = await t.as(ALICE, (r) => r.media.findById(m.id));
    expect(row).toMatchObject({ status: "ready", recordId: null, bytes: 3000, contentType: "image/webp" });
    expect(m.usage).toMatchObject({ usedBytes: 3000, usedCount: 1, heldBytes: 0, level: "ok" });
  });

  it("rejects empty, oversized and non-image bodies before processing", async () => {
    const t = setup();
    expect(error(await t.media.upload(ALICE, new Uint8Array()))).toMatchObject({ reason: "empty" });
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(FAKE_JPEG);
    expect(error(await t.media.upload(ALICE, big))).toMatchObject({
      code: "MEDIA_REJECTED",
      reason: "too_large",
      maxBytes: MAX_UPLOAD_BYTES,
    });
    const fakePng = new TextEncoder().encode("PNG but really text");
    expect(error(await t.media.upload(ALICE, fakePng))).toMatchObject({ reason: "unsupported_type" });
    expect(t.processor.specs).toHaveLength(0);
    expect(t.store.objects.size).toBe(0);
  });

  it("passes the processor's rejection through, stores nothing, and still counts the attempt", async () => {
    const t = setup({ uploadsPerMinute: 3 });
    for (const reason of ["undecodable", "too_many_pixels", "too_small"] as const) {
      t.processor.reject = reason;
      expect(error(await t.media.upload(ALICE, FAKE_PNG))).toMatchObject({ code: "MEDIA_REJECTED", reason });
    }
    expect(t.processor.specs.map((s) => s.sniffed)).toEqual(["image/png", "image/png", "image/png"]);
    expect(t.store.objects.size).toBe(0);
    // The released reservations: nothing counted, nothing served, GC removes them.
    const rows = await t.as(ALICE, (r) => r.media.listAll());
    expect(rows.map((m) => [m.status, m.bytes])).toEqual([
      ["deleting", 0],
      ["deleting", 0],
      ["deleting", 0],
    ]);
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 0, usedCount: 0 });
    // Three rejected images used up this minute: the fourth is refused before decoding.
    t.processor.reject = null;
    expect(error(await t.media.upload(ALICE, FAKE_JPEG))).toMatchObject({ code: "RATE_LIMITED" });
    expect(t.processor.specs).toHaveLength(3);
    // Within the rate window GC keeps them (they are the attempts); after it, one statement drops them.
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 0, attempts: 0 });
    expect(await t.as(ALICE, (r) => r.media.listAll())).toHaveLength(3);
    t.clock.advance(61_000);
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 0, attempts: 3 });
    expect(await t.as(ALICE, (r) => r.media.listAll())).toEqual([]);
  });

  it("upload + discard cannot get round the per-minute limit: the 31st attempt is RATE_LIMITED", async () => {
    const t = setup();
    for (let i = 0; i < 30; i++) {
      const m = await uploaded(t);
      expect(value(await t.media.discardUnsaved(ALICE, m.id))).toEqual({ freedBytes: 3000 });
    }
    expect(t.store.objects.size).toBe(0);
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 0, usedCount: 0 });
    expect(error(await t.media.upload(ALICE, FAKE_JPEG))).toEqual({
      code: "RATE_LIMITED",
      retryAfterSeconds: 60,
    });
    t.clock.advance(61_000);
    await uploaded(t);
  });

  it("GC stops deleting objects at the deadline; the rest stay `deleting` for the next run", async () => {
    const t = setup();
    for (let i = 0; i < 3; i++) await uploaded(t);
    t.clock.advance(25 * HOUR);
    const original = t.store.delete.bind(t.store);
    let calls = 0;
    t.store.delete = async (key) => {
      if (++calls === 3) t.clock.advance(60_000); // the first row's objects took past the deadline
      return original(key);
    };
    const deadline = new Date(t.clock.now().getTime() + 30_000);
    expect(await t.media.collectGarbage(ALICE, { deadline })).toMatchObject({ deleted: 1, deferred: 2 });
    expect((await t.as(ALICE, (r) => r.media.listAll())).map((m) => m.status)).toEqual([
      "deleting",
      "deleting",
    ]);
    expect(await t.media.collectGarbage(ALICE, { batch: 1 })).toMatchObject({ deleted: 1, deferred: 0 });
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 1 });
    expect(t.store.objects.size).toBe(0);
  });

  it("refuses a full storage before decoding the image", async () => {
    const t = setup({ quotaBytes: 6000 });
    await uploaded(t);
    await uploaded(t);
    expect(t.processor.specs).toHaveLength(2);
    expect(error(await t.media.upload(ALICE, FAKE_JPEG))).toMatchObject({
      code: "QUOTA_EXCEEDED",
      ceiling: "quota",
      incomingBytes: 0,
      usage: { usedBytes: 6000, level: "full" },
    });
    expect(t.processor.specs).toHaveLength(2);
  });

  it("enforces the quota over used bytes; photos held for undo do not count, up to twice the quota", async () => {
    const t = setup({ quotaBytes: 7000 });
    const a = await uploaded(t);
    await uploaded(t);
    const full = error(await t.media.upload(ALICE, FAKE_JPEG));
    expect(full).toMatchObject({ code: "QUOTA_EXCEEDED", ceiling: "quota", incomingBytes: 3000 });
    if (full.code !== "QUOTA_EXCEEDED") throw new Error("unreachable");
    expect(full.usage).toMatchObject({ usedBytes: 6000, limitBytes: 7000, level: "warn" });
    // Save a, then remove it from the record: it becomes held for undo and stops counting.
    const rec = value(await createDish(t, a.src));
    value(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: rec.recordId,
        data: { photo: null },
      }),
    );
    const u = value(await t.media.usage(ALICE));
    expect(u).toMatchObject({ usedBytes: 3000, heldBytes: 3000, heldCount: 1 });
    expect(u.nextReleaseAt?.toISOString()).toBe("2026-03-31T10:00:00.000Z");
    await uploaded(t); // used 6000, held 3000
    // used 6000 + 3000 > 7000 → quota; and the held ceiling: used + held + new > 14000 is checked too.
    expect(error(await t.media.upload(ALICE, FAKE_JPEG))).toMatchObject({ ceiling: "quota" });
    // Bob is unaffected.
    expect((await uploaded(t, BOB)).usage.usedBytes).toBe(3000);
  });

  it("refuses churn past twice the quota (used + held) with the held ceiling", async () => {
    const t = setup({ quotaBytes: 6000 });
    const rec = value(await createDish(t));
    for (let i = 0; i < 4; i++) {
      const m = await uploaded(t);
      value(
        await t.services.records.upsert(ALICE, user, {
          packType: "dishes",
          id: rec.recordId,
          data: { photo: { src: m.src, alt: "x" } },
        }),
      );
    }
    // 4 uploads: 1 in use (3000) + 3 held (9000) = 12000 = 2 × quota.
    expect(error(await t.media.upload(ALICE, FAKE_JPEG))).toMatchObject({
      code: "QUOTA_EXCEEDED",
      ceiling: "held",
    });
  });

  it("limits uploads per minute per user", async () => {
    const t = setup({ uploadsPerMinute: 2 });
    await uploaded(t);
    await uploaded(t);
    expect(error(await t.media.upload(ALICE, FAKE_JPEG))).toEqual({
      code: "RATE_LIMITED",
      retryAfterSeconds: 60,
    });
    await uploaded(t, BOB);
    t.clock.advance(61_000);
    await uploaded(t);
  });

  it("a storage failure throws and leaves no objects and nothing counted (the attempt is)", async () => {
    const t = setup();
    t.store.failPut.add("never");
    const original = t.store.put.bind(t.store);
    let n = 0;
    t.store.put = async (key, bytes, type) => {
      if (++n === 2) throw new Error("R2 down");
      return original(key, bytes, type);
    };
    await expect(t.media.upload(ALICE, FAKE_JPEG)).rejects.toThrow("R2 down");
    expect(t.store.objects.size).toBe(0);
    expect((await t.as(ALICE, (r) => r.media.listAll())).map((m) => m.status)).toEqual(["deleting"]);
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 0, usedCount: 0 });
  });

  it("usage levels: warn from 80 %, critical from 95 %, full at 100 %", () => {
    expect(usageLevel(79, 100)).toBe("ok");
    expect(usageLevel(80, 100)).toBe("warn");
    expect(usageLevel(95, 100)).toBe("critical");
    expect(usageLevel(100, 100)).toBe("full");
  });
});

describe("the record write path", () => {
  it("a user create attaches the upload; replacing holds the old one; undo re-attaches it", async () => {
    const t = setup();
    const a = await uploaded(t);
    const b = await uploaded(t);
    const rec = value(await createDish(t, a.src));
    expect(await t.as(ALICE, (r) => r.media.findById(a.id))).toMatchObject({
      recordId: rec.recordId,
      detachedAt: null,
    });
    t.clock.advance(HOUR);
    const replaced = value(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: rec.recordId,
        data: { photo: { src: b.src, alt: "Pad thai, again" } },
      }),
    );
    const aRow = await t.as(ALICE, (r) => r.media.findById(a.id));
    expect(aRow?.detachedAt?.toISOString()).toBe("2026-03-01T11:00:00.000Z");
    expect(await t.as(ALICE, (r) => r.media.findById(b.id))).toMatchObject({ detachedAt: null });
    // Undo the replacement: a is back in use, b is held.
    value(
      await t.services.history.revert(ALICE, user, {
        recordId: rec.recordId,
        revisionId: replaced.revisionId,
      }),
    );
    expect(await t.as(ALICE, (r) => r.media.findById(a.id))).toMatchObject({ detachedAt: null });
    expect((await t.as(ALICE, (r) => r.media.findById(b.id)))?.detachedAt).not.toBeNull();
    expect(value(await t.services.records.get(ALICE, rec.recordId)).data.photo).toMatchObject({ src: a.src });
  });

  it("archiving keeps the photo in use", async () => {
    const t = setup();
    const a = await uploaded(t);
    const rec = value(await createDish(t, a.src));
    value(await t.services.records.archive(ALICE, user, rec.recordId));
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 3000, heldBytes: 0 });
  });

  it("refuses media of another tenant, unknown ids, uploads not ready and another record's photo", async () => {
    const t = setup();
    const bobs = await uploaded(t, BOB);
    const unknown = "/media/0000dead-0000-4000-8000-000000000000";
    const pending = "/media/0000beef-0000-4000-8000-000000000000";
    await t.as(ALICE, (r) =>
      r.media.insert({
        id: "0000beef-0000-4000-8000-000000000000",
        keys: { s: "a", m: "b", l: "c" },
        contentType: "image/webp",
        bytes: 1,
        width: 1,
        height: 1,
        createdAt: new Date(),
      }),
    );
    for (const src of [bobs.src, unknown, pending]) {
      const e = error(await createDish(t, src));
      expect(e).toMatchObject({
        code: "VALIDATION_FAILED",
        errors: [{ path: "/photo/src", code: "unknown_media" }],
      });
    }
    // Same-user reuse in a second record is refused too (one upload belongs to one record).
    const a = await uploaded(t);
    value(await createDish(t, a.src));
    const again = error(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        data: { title: "Another", photo: { src: a.src, alt: "x" } },
      }),
    );
    expect(again).toMatchObject({ errors: [{ code: "unknown_media" }] });
    // Nothing was attached to anything by the failed writes.
    expect(await t.as(BOB, (r) => r.media.findById(bobs.id))).toMatchObject({ recordId: null });
  });

  it("legacy bundled paths: kept when already stored, never newly introduced", async () => {
    const t = setup();
    const legacy = { src: "/recipe-photos/pad-thai-chives.jpg", alt: "Pad thai" };
    const e = error(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        data: { title: "X", photo: legacy },
      }),
    );
    expect(e).toMatchObject({ errors: [{ path: "/photo/src", code: "legacy_photo" }] });
    // A record that already holds one (seeded before uploads) stays editable.
    const id = "00000000-0000-4000-8000-00000000cafe";
    await t.as(ALICE, (r) =>
      r.records.insert({
        id,
        packType: "dishes",
        schemaVersion: 1,
        data: { title: "Old", photo: legacy },
        searchText: "",
      }),
    );
    value(await t.services.records.upsert(ALICE, user, { packType: "dishes", id, data: { rating: 4 } }));
  });
});

describe("agents and photos (spec 07 D5)", () => {
  it("rejects an agent create with a photo, auto and staged, without writing anything", async () => {
    const t = setup();
    const a = await uploaded(t);
    for (const packType of ["dishes", "drafts"]) {
      const e = error(
        await t.services.records.upsert(ALICE, agent, {
          packType,
          data: { title: "Pad thai", photo: { src: a.src, alt: "x" } },
        }),
      );
      expect(e).toMatchObject({
        code: "VALIDATION_FAILED",
        errors: [{ path: "/photo", code: "photo_dashboard_managed" }],
      });
    }
    expect(await t.as(ALICE, (r) => r.pending.list({}))).toEqual([]);
    expect(await t.as(ALICE, (r) => r.media.findById(a.id))).toMatchObject({ recordId: null });
  });

  it("rejects an agent update that sets, changes or removes a photo; omitting it keeps the photo", async () => {
    const t = setup();
    const a = await uploaded(t);
    const b = await uploaded(t);
    const rec = value(await createDish(t, a.src));
    for (const photo of [{ src: b.src, alt: "x" }, { alt: "Different words" }, null]) {
      const e = error(
        await t.services.records.upsert(ALICE, agent, {
          packType: "dishes",
          id: rec.recordId,
          data: { photo },
        }),
      );
      expect(e).toMatchObject({ errors: [{ path: "/photo", code: "photo_dashboard_managed" }] });
    }
    value(
      await t.services.records.upsert(ALICE, agent, {
        packType: "dishes",
        id: rec.recordId,
        data: { rating: 5 },
      }),
    );
    const data = value(await t.services.records.get(ALICE, rec.recordId)).data;
    expect(data).toMatchObject({ rating: 5, photo: { src: a.src, alt: "Pad thai" } });
  });

  it("a staged agent update without a photo, approved later, keeps the photo", async () => {
    const t = setup();
    const a = await uploaded(t);
    const rec = value(
      await t.services.records.upsert(ALICE, user, {
        packType: "drafts",
        data: { title: "Pad thai", photo: { src: a.src, alt: "Pad thai" } },
      }),
    );
    const staged = value(
      await t.services.records.upsert(ALICE, agent, {
        packType: "drafts",
        id: rec.recordId,
        data: { rating: 3 },
      }),
    );
    expect(staged.status).toBe("pending");
    value(await t.services.pending.approve(ALICE, user, staged.pendingChangeId ?? ""));
    expect(value(await t.services.records.get(ALICE, rec.recordId)).data.photo).toMatchObject({ src: a.src });
  });
});

describe("garbage collection", () => {
  it("deletes unsaved uploads after 24 h and held photos 30 days after removal", async () => {
    const t = setup();
    const unsaved = await uploaded(t);
    const kept = await uploaded(t);
    const removed = await uploaded(t);
    value(await createDish(t, kept.src));
    const rec2 = value(await createDish(t, removed.src, "Shakshuka"));
    value(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: rec2.recordId,
        data: { photo: null },
      }),
    );

    t.clock.advance(23 * HOUR);
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 0 });
    t.clock.advance(2 * HOUR);
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 1, freedBytes: 3000 });
    expect(await t.as(ALICE, (r) => r.media.findById(unsaved.id))).toBeNull();

    t.clock.advance(28 * DAY); // removed 29 days ago
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 0 });
    t.clock.advance(DAY);
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 1 });
    expect(await t.as(ALICE, (r) => r.media.findById(removed.id))).toBeNull();
    // The photo in use is never collected; its objects are still there.
    expect(await t.as(ALICE, (r) => r.media.findById(kept.id))).toMatchObject({ status: "ready" });
    expect(t.store.objects.size).toBe(3);
  });

  it("undo after the hold brings the record back without the photo that is gone", async () => {
    const t = setup();
    const a = await uploaded(t);
    const rec = value(await createDish(t, a.src));
    const removal = value(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: rec.recordId,
        data: { photo: null },
      }),
    );
    t.clock.advance(31 * DAY);
    await t.media.collectGarbage(ALICE);
    const undo = await t.services.history.revert(ALICE, user, {
      recordId: rec.recordId,
      revisionId: removal.revisionId,
    });
    value(undo);
    expect(value(await t.services.records.get(ALICE, rec.recordId)).data.photo).toBeUndefined();
  });

  it("re-attaches a held row its record still shows, and retries rows whose objects failed to delete", async () => {
    const t = setup();
    const a = await uploaded(t);
    const b = await uploaded(t);
    const rec = value(await createDish(t, a.src));
    // Drift: mark a held although the record still shows it.
    await t.as(ALICE, (r) => r.media.detach(a.id, t.clock.now()));
    t.clock.advance(31 * DAY);
    const bRow = await t.as(ALICE, (r) => r.media.findById(b.id));
    t.store.failDelete.add(bRow?.keys.m ?? "");
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ reattached: 1, deleted: 0, failed: 1 });
    expect(await t.as(ALICE, (r) => r.media.findById(a.id))).toMatchObject({
      detachedAt: null,
      recordId: rec.recordId,
    });
    expect(await t.as(ALICE, (r) => r.media.findById(b.id))).toMatchObject({ status: "deleting" });
    // Not served while deleting.
    expect(error(await t.media.open(ALICE, b.id, "m"))).toMatchObject({ code: "NOT_FOUND" });
    t.store.failDelete.clear();
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 1 });
  });

  it("a save or undo racing GC: rows attached after listing are left alone; attach after marking fails", async () => {
    const t = setup();
    const unsaved = await uploaded(t);
    const rec = value(await createDish(t));
    const removedFrom = value(await createDish(t, (await uploaded(t)).src, "Shakshuka"));
    value(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: removedFrom.recordId,
        data: { photo: null },
      }),
    );
    t.clock.advance(30 * DAY + 1);
    // GC lists both, then (before it marks) the user saves the upload and undoes the removal.
    const listMedia = t.uow.forTenant.bind(t.uow);
    const raced = { done: false };
    t.uow.forTenant = (async (userId: string, fn: (r: TenantRepos) => Promise<unknown>) =>
      listMedia(userId, async (repos) => {
        const listGcCandidates = repos.media.listGcCandidates.bind(repos.media);
        const media = {
          ...repos.media,
          listGcCandidates: async (q: Parameters<typeof listGcCandidates>[0]) => {
            const rows = await listGcCandidates(q);
            if (!raced.done) {
              raced.done = true;
              // The in-memory UoW runs transactions one after another; model the interleaving here.
              await repos.media.attach(unsaved.id, rec.recordId, t.clock.now());
              await repos.media.attach(
                rows.find((m) => m.recordId === removedFrom.recordId)?.id ?? "",
                removedFrom.recordId,
                t.clock.now(),
              );
            }
            return rows;
          },
        };
        return fn({ ...repos, media });
      })) as typeof t.uow.forTenant;
    expect(await t.media.collectGarbage(ALICE)).toMatchObject({ deleted: 0 });
    t.uow.forTenant = listMedia;
    expect(t.store.objects.size).toBe(6);
    expect((await t.as(ALICE, (r) => r.media.listAll())).every((m) => m.status === "ready")).toBe(true);

    // The other order: GC marked first. A save of that upload then fails cleanly, an undo drops it.
    const late = await uploaded(t);
    t.clock.advance(25 * HOUR);
    await t.as(ALICE, (r) =>
      r.media.markCollectable([late.id], { uploadsBefore: t.clock.now(), detachedBefore: new Date(0) }),
    );
    expect(error(await createDish(t, late.src, "Too late"))).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "/photo/src", code: "unknown_media" }],
    });
  });

  it("one upload cannot be saved to two records", async () => {
    const t = setup();
    const a = await uploaded(t);
    value(await createDish(t, a.src));
    expect(error(await createDish(t, a.src, "Second"))).toMatchObject({
      errors: [{ path: "/photo/src", code: "unknown_media" }],
    });
  });

  it("discardUnsaved deletes the caller's own unsaved upload only", async () => {
    const t = setup();
    const a = await uploaded(t);
    const b = await uploaded(t);
    value(await createDish(t, b.src));
    expect(value(await t.media.usage(ALICE))).toMatchObject({ unsavedBytes: 3000, unsavedCount: 1 });
    expect(error(await t.media.discardUnsaved(BOB, a.id))).toEqual({ code: "NOT_FOUND", id: a.id });
    expect(error(await t.media.discardUnsaved(ALICE, b.id))).toEqual({ code: "NOT_FOUND", id: b.id });
    expect(error(await t.media.discardUnsaved(ALICE, "nope"))).toMatchObject({ code: "NOT_FOUND" });
    expect(value(await t.media.discardUnsaved(ALICE, a.id))).toEqual({ freedBytes: 3000 });
    // Objects gone; the row stays as an objectless attempt (not counted, not servable).
    expect(await t.as(ALICE, (r) => r.media.findById(a.id))).toMatchObject({ status: "deleting", bytes: 0 });
    expect(error(await t.media.discardUnsaved(ALICE, a.id))).toEqual({ code: "NOT_FOUND", id: a.id });
    expect(t.store.objects.size).toBe(3);
    expect(value(await t.media.usage(ALICE))).toMatchObject({
      usedBytes: 3000,
      unsavedBytes: 0,
      unsavedCount: 0,
    });
  });

  it("purgeUser deletes every object and row of that user only", async () => {
    const t = setup();
    const a = await uploaded(t);
    await createDish(t, a.src);
    await uploaded(t);
    await uploaded(t, BOB);
    expect(await t.media.purgeUser(ALICE)).toEqual({ deleted: 2 });
    expect(await t.as(ALICE, (r) => r.media.listAll())).toEqual([]);
    expect(await t.as(BOB, (r) => r.media.listAll())).toHaveLength(1);
    expect([...t.store.objects.keys()].every((k) => k.startsWith("u/user-bob/"))).toBe(true);
  });
});

describe("serving and storage", () => {
  it("open: redirect with a signed URL, bytes without one, NOT_FOUND for others and malformed ids", async () => {
    const t = setup();
    const a = await uploaded(t);
    const local = value(await t.media.open(ALICE, a.id, "s"));
    expect(local).toMatchObject({ kind: "bytes", contentType: "image/webp" });
    t.store.signedBase = "https://bucket.acct.r2.cloudflarestorage.com";
    const signed = value(await t.media.open(ALICE, a.id, "l"));
    expect(signed.kind).toBe("redirect");
    if (signed.kind === "redirect") expect(signed.url).toMatch(/\/u\/user-alice\/.+\/l\.webp$/);
    expect(error(await t.media.open(BOB, a.id, "m"))).toEqual({ code: "NOT_FOUND", id: a.id });
    expect(error(await t.media.open(ALICE, "../../etc", "m"))).toMatchObject({ code: "NOT_FOUND" });
  });

  it("storage lists the largest photos in use with their records; remove is an undoable edit", async () => {
    const t = setup();
    const a = await uploaded(t);
    t.processor.bytesPerVariant = 5000;
    const b = await uploaded(t);
    const ra = value(await createDish(t, a.src));
    const rb = value(
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        data: { title: "Shakshuka", photo: { src: b.src, alt: "Shakshuka" } },
      }),
    );
    const s = value(await t.media.storage(ALICE));
    expect(s.largest.map((p) => [p.id, p.recordTitle, p.recordId])).toEqual([
      [b.id, "Shakshuka", rb.recordId],
      [a.id, "Pad thai", ra.recordId],
    ]);
    expect(s.usage.usedBytes).toBe(18000);
    const removed = value(await t.media.removeFromRecord(ALICE, user, b.id));
    expect(removed.changedFields).toEqual(["photo"]);
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 3000, heldBytes: 15000 });
    expect(error(await t.media.removeFromRecord(ALICE, user, b.id))).toMatchObject({ code: "NOT_FOUND" });
    expect(error(await t.media.removeFromRecord(BOB, user, a.id))).toMatchObject({ code: "NOT_FOUND" });
    value(
      await t.services.history.revert(ALICE, user, { recordId: rb.recordId, revisionId: removed.revisionId }),
    );
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 18000, heldBytes: 0 });
  });

  it("remove on an archived record: a plain refusal, nothing changed", async () => {
    const t = setup();
    const a = await uploaded(t);
    const rec = value(await createDish(t, a.src));
    value(await t.services.records.archive(ALICE, user, rec.recordId));
    expect(error(await t.media.removeFromRecord(ALICE, user, a.id))).toEqual({
      code: "INVALID_STATE",
      message: "Restore the record to remove its photo.",
    });
    expect(value(await t.media.usage(ALICE))).toMatchObject({ usedBytes: 3000, heldBytes: 0 });
  });
});
