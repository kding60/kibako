// Spec 09 D3: read-only principals. Deny by default at service entry and in the repositories.
import { describe, expect, it } from "vitest";
import {
  createLinkPreviewService,
  createMediaService,
  createPackRegistry,
  createServices,
  HistoryService,
  LINK_PREVIEW_READ_METHODS,
  LinkPreviewService,
  MEDIA_READ_METHODS,
  MediaService,
  PackSettingsService,
  PendingService,
  READ_ONLY_DEMO_MESSAGE,
  READ_REPO_METHODS,
  READ_SERVICE_METHODS,
  ReadOnlyError,
  RecordService,
  readOnlyUnitOfWork,
  type TenantRepos,
  type UnitOfWork,
  UserSettingsService,
  ViewService,
} from "../../src/index.ts";
import { runService } from "../../src/services/support.ts";
import {
  FakeImageProcessor,
  fixedClock,
  InMemoryMediaStore,
  InMemoryUnitOfWork,
  sequentialIds,
} from "../../src/testing/index.ts";
import { ALICE, APP_URL, agent, snapshot, testPacks, user, value } from "../services/setup.ts";

const REFUSED = { ok: false, error: { code: "READ_ONLY_DEMO", message: READ_ONLY_DEMO_MESSAGE } };

/** Counts tenant transactions, to prove a refused call never opened one. */
function countingUow(inner: UnitOfWork): UnitOfWork & { opened: number } {
  const uow = {
    opened: 0,
    forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
      uow.opened++;
      return inner.forTenant(userId, fn);
    },
  };
  return uow;
}

/** Every method a class defines (own prototype, constructor excluded), public or not. */
function methodsOf(cls: { prototype: object }): string[] {
  return Object.getOwnPropertyNames(cls.prototype).filter(
    (n) =>
      n !== "constructor" && typeof Object.getOwnPropertyDescriptor(cls.prototype, n)?.value === "function",
  );
}

async function seeded() {
  const clock = fixedClock("2026-03-01T10:00:00.000Z");
  const store = new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") });
  const packs = createPackRegistry(testPacks);
  const base = { packs, clock, ids: sequentialIds("bb"), appUrl: APP_URL };
  const rw = createServices({ ...base, uow: store });
  const note = value(
    await rw.records.upsert(ALICE, user, { packType: "notes", data: { title: "Pad thai" } }),
  );
  value(
    await rw.records.upsert(ALICE, user, { packType: "notes", id: note.recordId, data: { notes: "Lime" } }),
  );
  value(await rw.records.upsert(ALICE, agent, { packType: "drafts", data: { title: "Waiting" } }));
  const uow = countingUow(store);
  const ro = createServices({ ...base, uow, access: "read-only" });
  const as = <T>(userId: string, fn: (repos: TenantRepos) => Promise<T>) => store.forTenant(userId, fn);
  return { store, uow, ro, rw, as, note, packs, clock };
}

const SERVICE_CLASSES = {
  records: RecordService,
  pending: PendingService,
  history: HistoryService,
  views: ViewService,
  packSettings: PackSettingsService,
  userSettings: UserSettingsService,
} as const;

describe("read-only services (layer 1: service entry)", () => {
  it("refuses every method that is not a declared read, without opening a transaction", async () => {
    const { ro, uow, as } = await seeded();
    const before = await snapshot(as, ALICE);
    let refused = 0;
    for (const [name, cls] of Object.entries(SERVICE_CLASSES)) {
      const reads: readonly string[] = READ_SERVICE_METHODS[name as keyof typeof SERVICE_CLASSES];
      const service = ro[name as keyof typeof SERVICE_CLASSES] as unknown as Record<
        string,
        (...a: unknown[]) => unknown
      >;
      for (const method of methodsOf(cls)) {
        if (reads.includes(method)) continue;
        const opened = uow.opened;
        const result = await service[method]?.(ALICE, user, { packType: "notes", data: { title: "x" } });
        expect(result, `${name}.${method}`).toEqual(REFUSED);
        expect(uow.opened, `${name}.${method} opened a transaction`).toBe(opened);
        refused++;
      }
    }
    // The writes the brief names are among them (a sanity check on the enumeration).
    expect(refused).toBeGreaterThanOrEqual(12);
    expect(await snapshot(as, ALICE)).toEqual(before);
  });

  it("the named writes: upsert, patchField, archive, restore, revert, approve, reject, approveAll, settings, views", async () => {
    const { ro, note, as } = await seeded();
    const pendingId = (await as(ALICE, (r) => r.pending.list({ status: "pending" })))[0]?.id ?? "";
    const results = [
      await ro.records.upsert(ALICE, user, { packType: "notes", data: { title: "New" } }),
      await ro.records.upsert(ALICE, user, { packType: "notes", id: note.recordId, data: { notes: "x" } }),
      await ro.records.patchField(ALICE, user, note.recordId, "data.notes", "y"),
      await ro.records.archive(ALICE, user, note.recordId),
      await ro.records.restore(ALICE, user, note.recordId),
      await ro.history.revert(ALICE, user, { recordId: note.recordId }),
      await ro.pending.approve(ALICE, user, pendingId),
      await ro.pending.reject(ALICE, pendingId),
      await ro.pending.approveAll(ALICE, user),
      await ro.pending.resolve(ALICE, agent, pendingId, "approve"),
      await ro.views.saveOverride(ALICE, "notes", {}),
      await ro.views.resetOverride(ALICE, "notes"),
      await ro.packSettings.update(ALICE, "notes", { enabled: false }),
      await ro.userSettings.update(ALICE, { allowChatApprovals: true }),
    ];
    for (const r of results) expect(r).toEqual(REFUSED);
  });

  it("reads return what the read-write services return", async () => {
    const { ro, rw, note } = await seeded();
    expect(await ro.records.get(ALICE, note.recordId)).toEqual(await rw.records.get(ALICE, note.recordId));
    expect(await ro.records.list(ALICE, { packType: "notes" })).toEqual(
      await rw.records.list(ALICE, { packType: "notes" }),
    );
    expect(await ro.records.search(ALICE, { query: "pad" })).toEqual(
      await rw.records.search(ALICE, { query: "pad" }),
    );
    expect(await ro.records.countsByPack(ALICE)).toEqual(await rw.records.countsByPack(ALICE));
    expect(await ro.records.getSchema(ALICE)).toEqual(await rw.records.getSchema(ALICE));
    expect(await ro.pending.list(ALICE, { status: "pending" })).toEqual(
      await rw.pending.list(ALICE, { status: "pending" }),
    );
    expect(await ro.pending.countPending(ALICE)).toEqual(await rw.pending.countPending(ALICE));
    expect(await ro.history.list(ALICE, note.recordId)).toEqual(await rw.history.list(ALICE, note.recordId));
    expect(await ro.history.recentActivity(ALICE)).toEqual(await rw.history.recentActivity(ALICE));
    expect(await ro.views.getView(ALICE, "notes")).toEqual(await rw.views.getView(ALICE, "notes"));
    expect(await ro.packSettings.list(ALICE)).toEqual(await rw.packSettings.list(ALICE));
    expect(await ro.userSettings.get(ALICE)).toEqual(await rw.userSettings.get(ALICE));
  });
});

describe("read-only repositories (layer 2)", () => {
  it("only declared reads are callable; every other repo method rejects with ReadOnlyError", async () => {
    const { store } = await seeded();
    const ro = readOnlyUnitOfWork(store);
    await ro.forTenant(ALICE, async (repos) => {
      for (const [name, repo] of Object.entries(repos) as [keyof TenantRepos, object][]) {
        const reads: readonly string[] = READ_REPO_METHODS[name];
        const methods = new Set<string>();
        for (let p: object | null = repo; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
          for (const n of Object.getOwnPropertyNames(p)) {
            if (n !== "constructor" && typeof (repo as Record<string, unknown>)[n] === "function")
              methods.add(n);
          }
        }
        expect(methods.size, name).toBeGreaterThan(0);
        for (const method of methods) {
          if (reads.includes(method)) continue;
          const call = (repo as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
          await expect(call?.("x", "y", "z"), `${name}.${method}`).rejects.toBeInstanceOf(ReadOnlyError);
        }
      }
      // Reads still work.
      expect((await repos.records.list({ packType: "notes" })).items).toHaveLength(1);
    });
  });

  it("a write hidden in a read path is refused and maps to READ_ONLY_DEMO (nothing written)", async () => {
    const { store, packs, as } = await seeded();
    const before = await snapshot(as, ALICE);
    const ro = readOnlyUnitOfWork(store);
    // A "read" that stamps something, the way a last-viewed marker would.
    const result = await runService(packs, async () =>
      ro.forTenant(ALICE, async (r) => {
        await r.records.list({ packType: "notes" });
        await r.userSettings.update({ allowChatApprovals: true });
        return { ok: true as const, value: null };
      }),
    );
    expect(result).toEqual(REFUSED);
    expect(await snapshot(as, ALICE)).toEqual(before);
    expect((await as(ALICE, (r) => r.userSettings.get())).allowChatApprovals).toBe(false);
  });
});

describe("read-only media and link previews", () => {
  function media(access: "read-only" | "read-write") {
    const clock = fixedClock("2026-03-01T10:00:00.000Z");
    const uow = countingUow(new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") }));
    const packs = createPackRegistry(testPacks);
    const ids = sequentialIds("bb");
    const services = createServices({ uow, packs, clock, ids, appUrl: APP_URL, access });
    const store = new InMemoryMediaStore();
    const m = createMediaService({
      uow,
      packs,
      clock,
      ids,
      store,
      processor: new FakeImageProcessor(),
      records: services.records,
      access,
    });
    return { m, uow, store, packs, clock };
  }

  it("upload, discard, remove, collectGarbage, purgeUser are refused before anything is stored", async () => {
    const { m, uow, store } = media("read-only");
    const opened = uow.opened;
    for (const method of methodsOf(MediaService)) {
      if ((MEDIA_READ_METHODS as readonly string[]).includes(method)) continue;
      const fn = (m as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
      expect(await fn?.(ALICE, new Uint8Array([1, 2, 3])), `media.${method}`).toEqual(REFUSED);
    }
    expect(uow.opened).toBe(opened);
    expect(store.objects.size).toBe(0);
  });

  it("usage and storage still read", async () => {
    const { m } = media("read-only");
    expect((await m.usage(ALICE)).ok).toBe(true);
    expect((await m.storage(ALICE)).ok).toBe(true);
    expect(m.limits.quotaBytes).toBeGreaterThan(0);
  });

  it("link previews: refresh and syncAfterWrite are refused before any fetch", async () => {
    const { m, uow, packs, clock } = media("read-only");
    let fetched = 0;
    const lp = createLinkPreviewService({
      uow,
      packs,
      clock,
      media: m,
      fetcher: {
        fetchPage: async () => {
          fetched++;
          throw new Error("no network in tests");
        },
        fetchImage: async () => {
          fetched++;
          throw new Error("no network in tests");
        },
      },
      reader: { read: () => ({ metas: [], jsonLd: [] }) },
      access: "read-only",
    });
    for (const method of methodsOf(LinkPreviewService)) {
      if ((LINK_PREVIEW_READ_METHODS as readonly string[]).includes(method)) continue;
      const fn = (lp as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
      expect(
        await fn?.(ALICE, user, "00000000-0000-4000-8000-000000000001"),
        `linkPreviews.${method}`,
      ).toEqual(REFUSED);
    }
    expect(fetched).toBe(0);
    expect((await lp.get(ALICE, "00000000-0000-4000-8000-000000000001")).ok).toBe(false); // NOT_FOUND: a read
  });
});
