import type { RevisionEntity, RevisionInsert, TenantRepos } from "@core/domain";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { InvalidCursorError, RecordNotFoundError } from "../src/index.ts";
import { createTestDb, rowsOf, type TestDb } from "../src/testing/index.ts";
import { insertRecord } from "./helpers.ts";

let t: TestDb;
let u: string;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  u = await t.seedUser();
});

const run = <T>(fn: (repos: TenantRepos) => Promise<T>) => t.uow.forTenant(u, fn);

function revisionInput(recordId: string, operation: RevisionEntity["operation"]): RevisionInsert {
  return {
    recordId,
    packType: "recipes",
    operation,
    schemaVersion: 1,
    previousData: operation === "create" ? null : { title: "before" },
    newData: { title: operation },
    previousStatus: operation === "create" ? null : "active",
    newStatus: "active",
    actor: "user",
    actorDetail: "dashboard",
    revertsRevisionId: null,
  };
}

describe("DrizzleRecordRepo", () => {
  it("round-trips insert / findById / update", async () => {
    const id = "0b9a3c4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e";
    const created = await run((r) =>
      r.records.insert({
        id,
        packType: "recipes",
        schemaVersion: 2,
        data: { title: "Pad Thai", tags: ["thai"], nested: { a: 1 } },
        searchText: "Pad Thai thai",
      }),
    );
    expect(created).toMatchObject({
      id,
      userId: u,
      packType: "recipes",
      schemaVersion: 2,
      status: "active",
      data: { title: "Pad Thai", tags: ["thai"], nested: { a: 1 } },
    });
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(Object.keys(created).sort()).toEqual(
      ["createdAt", "data", "id", "packType", "schemaVersion", "status", "updatedAt", "userId"].sort(),
    );

    const found = await run((r) => r.records.findById(id));
    expect(found).toEqual(created);

    const updated = await run((r) =>
      r.records.update(id, { data: { title: "Pad See Ew" }, status: "archived", schemaVersion: 3 }),
    );
    expect(updated).toMatchObject({ data: { title: "Pad See Ew" }, status: "archived", schemaVersion: 3 });
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
    expect(updated.createdAt).toEqual(created.createdAt);
  });

  it("update bumps updatedAt even within the creating transaction", async () => {
    const [c, up] = await run(async (r) => {
      const c = await insertRecord(r, "recipes", { title: "x" });
      return [c, await r.records.update(c.id, {})];
    });
    expect(up.updatedAt.getTime()).toBeGreaterThanOrEqual(c.updatedAt.getTime());
    const raw = rowsOf<{ later: boolean }>(
      await t.ownerDb.execute(sql`select updated_at > created_at as later from records where id = ${c.id}`),
    );
    expect(raw[0]?.later).toBe(true);
  });

  it("findById returns null for unknown or malformed ids; update throws RecordNotFoundError", async () => {
    await run(async (r) => {
      expect(await r.records.findById("6f1c0d7e-1111-4222-8333-444455556666")).toBeNull();
      expect(await r.records.findById("not-a-uuid")).toBeNull();
      await expect(r.records.update("6f1c0d7e-1111-4222-8333-444455556666", {})).rejects.toBeInstanceOf(
        RecordNotFoundError,
      );
      await expect(r.records.update("nope", {})).rejects.toBeInstanceOf(RecordNotFoundError);
    });
  });

  it("findByIdentity matches active records case-insensitively and trimmed on every field", async () => {
    await run(async (r) => {
      const a = await insertRecord(r, "relationships", { name: "  Ada Lovelace ", email: "ADA@x.org" });
      const archived = await insertRecord(r, "relationships", { name: "Ada Lovelace", email: "ada@x.org" });
      await r.records.update(archived.id, { status: "archived" });
      await insertRecord(r, "relationships", { name: "Ada Lovelace", email: "other@x.org" });
      await insertRecord(r, "recipes", { name: "Ada Lovelace", email: "ada@x.org" });

      const hits = await r.records.findByIdentity("relationships", {
        name: "ada lovelace",
        email: " ada@X.org",
      });
      expect(hits.map((h) => h.id)).toEqual([a.id]);
      expect(await r.records.findByIdentity("relationships", { name: "Grace" })).toEqual([]);
      expect(await r.records.findByIdentity("relationships", {})).toEqual([]);
    });
  });

  it("countsByPack counts active records only", async () => {
    await run(async (r) => {
      await insertRecord(r, "recipes", { title: "a" });
      await insertRecord(r, "recipes", { title: "b" });
      const c = await insertRecord(r, "relationships", { name: "c" });
      const d = await insertRecord(r, "relationships", { name: "d" });
      await r.records.update(d.id, { status: "archived" });
      void c;
      expect(await r.records.countsByPack()).toEqual({ recipes: 2, relationships: 1 });
    });
  });

  describe("list (keyset pagination)", () => {
    it("pages through (updated_at, id) desc with an opaque cursor and no duplicates", async () => {
      const ids = await run(async (r) => {
        const out: string[] = [];
        // same transaction ⇒ identical created/updated_at defaults: tie broken by id
        for (let i = 0; i < 7; i++) out.push((await insertRecord(r, "recipes", { title: `r${i}` })).id);
        await insertRecord(r, "relationships", { name: "other pack" });
        return out;
      });
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await run((r) =>
          r.records.list({ packType: "recipes", limit: 3, ...(cursor ? { cursor } : {}) }),
        );
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor ?? undefined;
        pages++;
      } while (cursor && pages < 10);
      expect(pages).toBe(3);
      expect(seen).toHaveLength(7);
      expect(new Set(seen)).toEqual(new Set(ids));
      expect([...seen]).toEqual([...ids].sort().reverse());
    });

    it("orders by updated_at desc and filters by status", async () => {
      const [first, second] = await run(async (r) => [
        await insertRecord(r, "recipes", { title: "first" }),
        await insertRecord(r, "recipes", { title: "second" }),
      ]);
      if (!first || !second) throw new Error("setup");
      await run((r) => r.records.update(first.id, { data: { title: "first, touched" } }));
      const page = await run((r) => r.records.list({ packType: "recipes" }));
      expect(page.items.map((i) => i.id)).toEqual([first.id, second.id]);
      expect(page.nextCursor).toBeNull();

      await run((r) => r.records.update(second.id, { status: "archived" }));
      const active = await run((r) => r.records.list({ packType: "recipes", status: "active" }));
      expect(active.items.map((i) => i.id)).toEqual([first.id]);
    });

    it("rejects a malformed cursor", async () => {
      for (const bad of ["garbage", Buffer.from('["x","y"]').toString("base64url")]) {
        await expect(run((r) => r.records.list({ packType: "recipes", cursor: bad }))).rejects.toBeInstanceOf(
          InvalidCursorError,
        );
      }
    });
  });

  describe("search", () => {
    beforeEach(async () => {
      await run(async (r) => {
        await insertRecord(r, "recipes", { title: "Pad Thai", cuisine: "thai", tags: ["noodles", "quick"] });
        await insertRecord(r, "recipes", { title: "Green Curry", cuisine: "thai", tags: ["curry"] });
        await insertRecord(r, "recipes", {
          title: "Carbonara",
          cuisine: "italian",
          tags: ["pasta", "quick"],
        });
        const old = await insertRecord(r, "recipes", { title: "Old Thai Soup", cuisine: "thai" });
        await r.records.update(old.id, { status: "archived" });
        await insertRecord(r, "relationships", { name: "Thai Nguyen", note: "50%_off coupon" });
      });
    });

    const titles = (rs: Array<{ data: Record<string, unknown> }>) =>
      rs.map((x) => x.data.title ?? x.data.name);

    it("defaults to active records across packs", async () => {
      const rs = await run((r) => r.records.search({}));
      expect(rs).toHaveLength(4);
      expect(titles(rs)).not.toContain("Old Thai Soup");
    });

    it("filters by pack and status", async () => {
      expect(await run((r) => r.records.search({ packType: "relationships" }))).toHaveLength(1);
      const archived = await run((r) => r.records.search({ statuses: ["archived"] }));
      expect(titles(archived)).toEqual(["Old Thai Soup"]);
      expect(await run((r) => r.records.search({ statuses: ["active", "archived"] }))).toHaveLength(5);
    });

    it("filters by JSONB containment (scalar equality and array contains)", async () => {
      const thai = await run((r) => r.records.search({ packType: "recipes", filters: { cuisine: "thai" } }));
      expect(titles(thai).sort()).toEqual(["Green Curry", "Pad Thai"]);
      const quick = await run((r) => r.records.search({ filters: { tags: ["quick"] } }));
      expect(titles(quick).sort()).toEqual(["Carbonara", "Pad Thai"]);
      const both = await run((r) => r.records.search({ filters: { cuisine: "thai", tags: ["quick"] } }));
      expect(titles(both)).toEqual(["Pad Thai"]);
    });

    it("full-text matches rank above substring-only matches", async () => {
      const rs = await run((r) => r.records.search({ text: "thai" }));
      // FTS token "thai" (title/cuisine/name) → score > 0.1
      expect(titles(rs).sort()).toEqual(["Green Curry", "Pad Thai", "Thai Nguyen"]);
      for (const x of rs) expect(x.score).toBeGreaterThan(0.1);
      // "carbo" is not a token: ILIKE fallback with score exactly 0.1
      const sub = await run((r) => r.records.search({ text: "carbo" }));
      expect(titles(sub)).toEqual(["Carbonara"]);
      expect(sub[0]?.score).toBeCloseTo(0.1, 6);
      // results are sorted by score desc
      const mixed = await run((r) => r.records.search({ text: "pad" }));
      const scores = mixed.map((x) => x.score);
      expect([...scores].sort((p, q) => q - p)).toEqual(scores);
    });

    it("escapes LIKE metacharacters in the substring fallback", async () => {
      expect(titles(await run((r) => r.records.search({ text: "%_" })))).toEqual(["Thai Nguyen"]);
      expect(await run((r) => r.records.search({ text: "%%%" }))).toEqual([]);
      expect(await run((r) => r.records.search({ text: "c_rry" }))).toEqual([]);
    });

    it("combines text with pack and filters; blank text is ignored", async () => {
      const rs = await run((r) =>
        r.records.search({ text: "quick", packType: "recipes", filters: { cuisine: "italian" } }),
      );
      expect(titles(rs)).toEqual(["Carbonara"]);
      const thaiQuick = await run((r) => r.records.search({ text: "thai", filters: { tags: ["quick"] } }));
      expect(titles(thaiQuick)).toEqual(["Pad Thai"]);
      expect(await run((r) => r.records.search({ text: "   " }))).toHaveLength(4);
    });

    it("clamps limit to 1..50 (default 20)", async () => {
      await run(async (r) => {
        for (let i = 0; i < 55; i++) await insertRecord(r, "bulk", { title: `bulk ${i}` });
      });
      expect(await run((r) => r.records.search({ packType: "bulk" }))).toHaveLength(20);
      expect(await run((r) => r.records.search({ packType: "bulk", limit: 500 }))).toHaveLength(50);
      expect(await run((r) => r.records.search({ packType: "bulk", limit: 0 }))).toHaveLength(1);
      expect(await run((r) => r.records.search({ packType: "bulk", limit: -3 }))).toHaveLength(1);
      expect(await run((r) => r.records.search({ packType: "bulk", limit: 7 }))).toHaveLength(7);
    });

    it("orders equal scores by updated_at desc", async () => {
      const curry = (await run((r) => r.records.search({ text: "curry" })))[0];
      if (!curry) throw new Error("setup");
      await run((r) => r.records.update(curry.id, { data: { ...curry.data } }));
      const rs = await run((r) => r.records.search({ packType: "recipes" }));
      expect(rs[0]?.id).toBe(curry.id);
      expect(rs.every((x) => x.score === 0)).toBe(true);
    });
  });
});

describe("DrizzleRevisionRepo", () => {
  it("orders by seq, including revisions inserted in the same transaction", async () => {
    const { recordId, inserted } = await run(async (r) => {
      const rec = await insertRecord(r, "recipes", { title: "x" });
      const inserted: RevisionEntity[] = [];
      for (const op of ["create", "update", "update", "archive", "restore"] as const) {
        inserted.push(await r.revisions.insert(revisionInput(rec.id, op)));
      }
      return { recordId: rec.id, inserted };
    });
    // same transaction ⇒ identical created_at; seq is the only valid ordering
    expect(new Set(inserted.map((x) => x.createdAt.getTime())).size).toBe(1);
    const seqs = inserted.map((x) => x.seq);
    expect([...seqs].sort((p, q) => p - q)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(5);

    const list = await run((r) => r.revisions.listForRecord(recordId));
    expect(list.map((x) => x.id)).toEqual([...inserted].reverse().map((x) => x.id));
    expect(await run((r) => r.revisions.latestForRecord(recordId))).toEqual(inserted.at(-1));
    expect(await run((r) => r.revisions.listForRecord(recordId, 2))).toHaveLength(2);
  });

  it("round-trips every field and supports revert links", async () => {
    const { rec, first, revert } = await run(async (r) => {
      const rec = await insertRecord(r, "recipes", { title: "x" });
      const first = await r.revisions.insert(revisionInput(rec.id, "create"));
      const revert = await r.revisions.insert({
        ...revisionInput(rec.id, "revert"),
        actor: "agent",
        actorDetail: "claude",
        revertsRevisionId: first.id,
        newStatus: "archived",
      });
      return { rec, first, revert };
    });
    expect(first).toMatchObject({
      recordId: rec.id,
      userId: u,
      packType: "recipes",
      operation: "create",
      previousData: null,
      previousStatus: null,
      newStatus: "active",
      actor: "user",
      actorDetail: "dashboard",
      revertsRevisionId: null,
    });
    expect(typeof first.seq).toBe("number");
    expect(revert).toMatchObject({ operation: "revert", revertsRevisionId: first.id, newStatus: "archived" });
    expect(await run((r) => r.revisions.findById(revert.id))).toEqual(revert);
    expect(await run((r) => r.revisions.findById("not-a-uuid"))).toBeNull();
    expect(await run((r) => r.revisions.latestForRecord("6f1c0d7e-1111-4222-8333-444455556666"))).toBeNull();
  });

  it("listRecent spans records, newest seq first, with a limit", async () => {
    const ids = await run(async (r) => {
      const a = await insertRecord(r, "recipes", { title: "a" });
      const b = await insertRecord(r, "recipes", { title: "b" });
      const out: string[] = [];
      out.push((await r.revisions.insert(revisionInput(a.id, "create"))).id);
      out.push((await r.revisions.insert(revisionInput(b.id, "create"))).id);
      out.push((await r.revisions.insert(revisionInput(a.id, "update"))).id);
      return out;
    });
    expect((await run((r) => r.revisions.listRecent())).map((x) => x.id)).toEqual([...ids].reverse());
    expect(await run((r) => r.revisions.listRecent(1))).toHaveLength(1);
  });
});

describe("DrizzlePendingChangeRepo", () => {
  const recordId = "7a7a7a7a-1111-4222-8333-444455556666";
  const input = (operation: "create" | "update" | "archive", packType = "recipes") => ({
    packType,
    recordId,
    operation,
    payload: operation === "archive" ? null : { title: operation },
    schemaVersion: 1,
    reason: "capture_mode_suggest" as const,
    actorDetail: "claude",
  });

  it("inserts as pending, lists, resolves, counts", async () => {
    const created = await run((r) => r.pending.insert(input("create")));
    expect(created).toMatchObject({
      userId: u,
      recordId,
      operation: "create",
      payload: { title: "create" },
      status: "pending",
      failure: null,
      resolvedAt: null,
      reason: "capture_mode_suggest",
    });
    const upd = await run((r) => r.pending.insert(input("update")));
    const other = await run((r) =>
      r.pending.insert({ ...input("archive", "relationships"), recordId: created.id }),
    );
    expect(other.payload).toBeNull();

    expect(await run((r) => r.pending.countPending())).toBe(3);
    expect((await run((r) => r.pending.listPendingForRecord(recordId))).map((p) => p.id)).toEqual([
      created.id,
      upd.id,
    ]);
    expect(await run((r) => r.pending.list({ packType: "relationships" }))).toHaveLength(1);

    const failure = [{ path: "/title", message: "Required" }];
    const failed = await run((r) => r.pending.resolve(upd.id, "failed", failure));
    expect(failed).toMatchObject({ status: "failed", failure });
    expect(failed.resolvedAt).toBeInstanceOf(Date);
    const approved = await run((r) => r.pending.resolve(created.id, "approved"));
    expect(approved).toMatchObject({ status: "approved", failure: null });

    expect(await run((r) => r.pending.countPending())).toBe(1);
    expect(await run((r) => r.pending.listPendingForRecord(recordId))).toEqual([]);
    expect((await run((r) => r.pending.list({ status: "pending" }))).map((p) => p.id)).toEqual([other.id]);
    expect(await run((r) => r.pending.list({}))).toHaveLength(3);
    expect(await run((r) => r.pending.list({ limit: 2 }))).toHaveLength(2);
    expect(await run((r) => r.pending.findById(approved.id))).toEqual(approved);
    await expect(run((r) => r.pending.resolve("bad-id", "rejected"))).rejects.toBeInstanceOf(
      RecordNotFoundError,
    );
  });
});

describe("DrizzleViewConfigRepo", () => {
  it("get / upsert / remove", async () => {
    await run(async (r) => {
      expect(await r.viewConfigs.get("recipes")).toBeNull();
      await r.viewConfigs.upsert("recipes", { layout: "cards" });
      await r.viewConfigs.upsert("recipes", { layout: "table", columns: ["title"] });
      expect(await r.viewConfigs.get("recipes")).toEqual({ layout: "table", columns: ["title"] });
      await r.viewConfigs.remove("recipes");
      expect(await r.viewConfigs.get("recipes")).toBeNull();
      await r.viewConfigs.remove("recipes");
    });
  });
});

describe("DrizzlePackSettingsRepo", () => {
  it("upserts partially, keeping unspecified fields", async () => {
    await run(async (r) => {
      expect(await r.packSettings.get("recipes")).toBeNull();
      await r.packSettings.upsert("recipes", {});
      expect(await r.packSettings.get("recipes")).toEqual({ enabled: true, captureMode: null });
      await r.packSettings.upsert("recipes", { captureMode: "explicit" });
      await r.packSettings.upsert("recipes", { enabled: false });
      expect(await r.packSettings.get("recipes")).toEqual({ enabled: false, captureMode: "explicit" });
      await r.packSettings.upsert("recipes", { captureMode: null });
      await r.packSettings.upsert("relationships", { captureMode: "auto" });
      expect(await r.packSettings.listAll()).toEqual({
        recipes: { enabled: false, captureMode: null },
        relationships: { enabled: true, captureMode: "auto" },
      });
    });
  });
});

describe("DrizzleUnitOfWork", () => {
  it("rolls back every write when fn throws", async () => {
    await expect(
      run(async (r) => {
        const rec = await insertRecord(r, "recipes", { title: "doomed" });
        await r.revisions.insert(revisionInput(rec.id, "create"));
        await r.pending.insert({
          packType: "recipes",
          recordId: rec.id,
          operation: "update",
          payload: {},
          schemaVersion: 1,
          reason: "non_additive_update",
          actorDetail: null,
        });
        await r.viewConfigs.upsert("recipes", {});
        await r.packSettings.upsert("recipes", { enabled: false });
        await r.userSettings.update({ allowChatApprovals: true });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const counts = rowsOf<{ n: number }>(
      await t.ownerDb.execute(sql`
        select (select count(*) from records) + (select count(*) from record_revisions)
             + (select count(*) from pending_changes) + (select count(*) from user_view_configs)
             + (select count(*) from user_pack_settings) + (select count(*) from user_settings) as n`),
    );
    expect(Number(counts[0]?.n)).toBe(0);
  });

  it("rolls back when a statement fails (e.g. a check constraint)", async () => {
    await expect(
      run(async (r) => {
        await insertRecord(r, "recipes", { title: "partial" });
        await r.revisions.insert({ ...revisionInput("6f1c0d7e-1111-4222-8333-444455556666", "create") });
      }),
    ).rejects.toThrow();
    expect(await run((r) => r.records.countsByPack())).toEqual({});
  });

  it("invalidates repositories that escape the callback", async () => {
    const leaked = await run(async (r) => r);
    await expect(leaked.records.findById("6f1c0d7e-1111-4222-8333-444455556666")).rejects.toThrow(
      /outside its UnitOfWork/,
    );
  });
});
