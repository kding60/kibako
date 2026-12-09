// Media (spec 07) end to end on PGlite as app_user with RLS: real domain services, real recipes pack,
// Drizzle media repo; the store and image processor are the in-memory fakes (adapters: @core/media).
import {
  type Clock,
  createPackRegistry,
  type MediaEntity,
  MediaService,
  type TenantRepos,
  type UnitOfWork,
} from "@core/domain";
import { FAKE_JPEG, fixedClock, randomIds } from "@core/domain/testing";
import { defaultPacks } from "@core/packs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../src/testing/index.ts";
import { agent, error, makeMedia, user, value } from "./helpers.ts";

let t: TestDb;
let alice: string;
let bob: string;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  alice = await t.seedUser();
  bob = await t.seedUser();
});

const recipe = (title: string, src?: string) => ({
  title,
  ingredients: [{ item: "rice noodles" }],
  instructions: ["Soak the noodles."],
  ...(src ? { photo: { src, alt: title } } : {}),
});

describe("media on Postgres", () => {
  it("upload → save → replace → undo → GC, with RLS-scoped bookkeeping", async () => {
    const clock = fixedClock("2026-03-01T10:00:00.000Z");
    const m = makeMedia(t.uow, clock);
    const a = value(await m.media.upload(alice, FAKE_JPEG));
    const b = value(await m.media.upload(alice, FAKE_JPEG));
    const rec = value(
      await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("Pad Thai", a.src) }),
    );
    const replaced = value(
      await m.services.records.upsert(alice, user, {
        packType: "recipes",
        id: rec.recordId,
        data: { photo: { src: b.src, alt: "Pad thai, plated" } },
      }),
    );
    expect(value(await m.media.usage(alice))).toMatchObject({ usedBytes: 3000, heldBytes: 3000 });
    value(
      await m.services.history.revert(alice, user, {
        recordId: rec.recordId,
        revisionId: replaced.revisionId,
      }),
    );
    expect(value(await m.media.usage(alice))).toMatchObject({
      usedBytes: 3000,
      heldBytes: 3000,
      heldCount: 1,
    });
    // b is now held; after the hold it is collected, a (in use) never.
    clock.advance(31 * 24 * 3_600_000);
    expect(await m.media.collectGarbage(alice)).toMatchObject({ deleted: 1 });
    const left = await t.uow.forTenant(alice, (r) => r.media.listAll());
    expect(left.map((x) => x.id)).toEqual([a.id]);
    expect(m.store.objects.size).toBe(3);
  });

  it("another user's media id: not servable, not attachable, and the agent rule holds on the real pack", async () => {
    const m = makeMedia(t.uow);
    const mine = value(await m.media.upload(alice, FAKE_JPEG));
    expect(error(await m.media.open(bob, mine.id, "m"))).toEqual({ code: "NOT_FOUND", id: mine.id });
    const stolen = error(
      await m.services.records.upsert(bob, user, { packType: "recipes", data: recipe("Stolen", mine.src) }),
    );
    expect(stolen).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "/photo/src", code: "unknown_media" }],
    });
    // Agents (recipes capture mode "suggest": would be staged) cannot set a photo either.
    const byAgent = error(
      await m.services.records.upsert(alice, agent, {
        packType: "recipes",
        data: recipe("Agent's", mine.src),
      }),
    );
    expect(byAgent).toMatchObject({ errors: [{ path: "/photo", code: "photo_dashboard_managed" }] });
    expect(value(await m.services.pending.list(alice, {})).items).toEqual([]);
    expect(value(await m.media.open(alice, mine.id, "s"))).toMatchObject({ kind: "bytes" });
  });

  it("concurrent uploads of one user cannot overshoot the quota (advisory lock)", async () => {
    const { media: limited } = makeMedia(t.uow, fixedClock(), { quotaBytes: 7000 });
    const results = await Promise.all([1, 2, 3, 4].map(() => limited.upload(alice, FAKE_JPEG)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok).map((r) => !r.ok && r.error.code)).toEqual([
      "QUOTA_EXCEEDED",
      "QUOTA_EXCEEDED",
    ]);
    expect(value(await limited.usage(alice)).usedBytes).toBe(6000);
  });

  it("purgeUser removes the user's rows and objects only", async () => {
    const m = makeMedia(t.uow);
    const a = value(await m.media.upload(alice, FAKE_JPEG));
    value(
      await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("Pad Thai", a.src) }),
    );
    value(await m.media.upload(bob, FAKE_JPEG));
    expect(await m.media.purgeUser(alice)).toEqual({ deleted: 1 });
    expect(await t.uow.forTenant(alice, (r) => r.media.listAll())).toEqual([]);
    expect(await t.uow.forTenant(bob, (r) => r.media.listAll())).toHaveLength(1);
    expect(m.store.objects.size).toBe(3);
  });

  // PGlite has one session, so two transactions cannot overlap here. The interleaving is reproduced
  // exactly instead: the GC acts on the candidate list it read BEFORE the save / undo committed (what
  // its transaction saw under READ COMMITTED), and its UPDATE then meets the committed row.
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;

  /** The GC of `m`, whose candidate listing returns `stale` (read before a concurrent commit). */
  function staleGc(m: ReturnType<typeof makeMedia>, clock: Clock, stale: MediaEntity[]): MediaService {
    const uow: UnitOfWork = {
      forTenant: (userId, fn) =>
        t.uow.forTenant(userId, (repos) => {
          const media = new Proxy(repos.media, {
            get(target, prop, receiver) {
              if (prop === "listGcCandidates") return async () => stale;
              const v: unknown = Reflect.get(target, prop, receiver);
              return typeof v === "function" ? v.bind(target) : v;
            },
          });
          return fn({ ...repos, media } satisfies TenantRepos);
        }),
    };
    return new MediaService({
      uow,
      packs: createPackRegistry(defaultPacks),
      clock,
      ids: randomIds,
      store: m.store,
      processor: m.processor,
      records: m.services.records,
    });
  }

  const candidates = (clock: Clock) =>
    t.uow.forTenant(alice, (r) =>
      r.media.listGcCandidates({
        uploadsBefore: new Date(clock.now().getTime() - 24 * HOUR),
        detachedBefore: new Date(clock.now().getTime() - 30 * DAY),
        limit: 500,
      }),
    );

  it("a save while GC runs: a save committed first keeps the photo; GC first makes the save fail cleanly", async () => {
    const clock = fixedClock("2026-03-01T10:00:00.000Z");
    const m = makeMedia(t.uow, clock);
    const a = value(await m.media.upload(alice, FAKE_JPEG));
    clock.advance(25 * HOUR); // a: an unsaved upload past the 24 h
    const listed = await candidates(clock);
    expect(listed.map((x) => x.id)).toEqual([a.id]);
    // The save commits between GC's listing and its marking.
    const rec = value(
      await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("Pad Thai", a.src) }),
    );
    expect(await staleGc(m, clock, listed).collectGarbage(alice)).toEqual({
      deleted: 0,
      freedBytes: 0,
      failed: 0,
      deferred: 0,
      reattached: 0,
      attempts: 0,
    });
    expect(await t.uow.forTenant(alice, (r) => r.media.findById(a.id))).toMatchObject({
      status: "ready",
      recordId: rec.recordId,
    });
    expect(m.store.objects.size).toBe(3);
    expect(value(await m.media.open(alice, a.id, "m")).kind).toBe("bytes");

    // The other order: GC marks (and deletes) first; the save then refuses the photo, nothing half-done.
    const b = value(await m.media.upload(alice, FAKE_JPEG));
    clock.advance(25 * HOUR);
    const marked = await t.uow.forTenant(alice, (r) =>
      r.media.markCollectable([b.id], {
        uploadsBefore: new Date(clock.now().getTime() - 24 * HOUR),
        detachedBefore: new Date(0),
      }),
    );
    expect(marked).toEqual([b.id]);
    const late = error(
      await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("Shakshuka", b.src) }),
    );
    expect(late).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "/photo/src", code: "unknown_media" }],
    });
    expect(await m.media.collectGarbage(alice)).toMatchObject({ deleted: 1 });
    expect((await t.uow.forTenant(alice, (r) => r.media.listAll())).map((x) => x.id)).toEqual([a.id]);
  });

  it("one upload cannot be saved to two records (conditional attach on Postgres)", async () => {
    const m = makeMedia(t.uow);
    const a = value(await m.media.upload(alice, FAKE_JPEG));
    value(await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("One", a.src) }));
    expect(
      error(
        await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("Two", a.src) }),
      ),
    ).toMatchObject({ errors: [{ path: "/photo/src", code: "unknown_media" }] });
  });

  it("an undo at the 30-day boundary: undo first keeps the photo; GC first, undo drops it", async () => {
    const clock = fixedClock("2026-03-01T10:00:00.000Z");
    const m = makeMedia(t.uow, clock);
    const a = value(await m.media.upload(alice, FAKE_JPEG));
    const rec = value(
      await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe("Pad Thai", a.src) }),
    );
    const removeA = () =>
      m.services.records.upsert(alice, user, {
        packType: "recipes",
        id: rec.recordId,
        data: { photo: null },
      });
    const first = value(await removeA());
    clock.advance(30 * DAY); // exactly 30 days: still held
    expect(await candidates(clock)).toEqual([]);
    clock.advance(1);
    const listed = await candidates(clock);
    expect(listed.map((x) => x.id)).toEqual([a.id]);
    // The undo commits between GC's listing and its marking.
    value(
      await m.services.history.revert(alice, user, { recordId: rec.recordId, revisionId: first.revisionId }),
    );
    // GC sees the record shows it again (self-heal path, a no-op attach); the re-checked predicate in
    // markCollectable is the second guard (repo contract: "markCollectable re-checks the GC predicate").
    expect(await staleGc(m, clock, listed).collectGarbage(alice)).toMatchObject({ deleted: 0, failed: 0 });
    expect(value(await m.services.records.get(alice, rec.recordId)).data.photo).toMatchObject({ src: a.src });
    expect(await t.uow.forTenant(alice, (r) => r.media.findById(a.id))).toMatchObject({
      status: "ready",
      detachedAt: null,
    });
    expect(m.store.objects.size).toBe(3);

    // GC first: the photo is gone; the undo restores the recipe without it.
    const second = value(await removeA());
    clock.advance(30 * DAY + 1);
    expect(await m.media.collectGarbage(alice)).toMatchObject({ deleted: 1 });
    value(
      await m.services.history.revert(alice, user, { recordId: rec.recordId, revisionId: second.revisionId }),
    );
    expect(value(await m.services.records.get(alice, rec.recordId)).data.photo).toBeUndefined();
    expect(m.store.objects.size).toBe(0);
  });
});
