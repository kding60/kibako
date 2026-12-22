// Adapter-agnostic contract suite for the ports (spec 03 §1). Runs against InMemoryUnitOfWork here and
// against the Drizzle UnitOfWork in @core/db, so the fake cannot drift from the real adapter.
// Rules for this file: use only the public port API; no assumptions about clocks, id formats or internals.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IdConflictError, InvalidCursorError, RecordNotFoundError, StaleStateError } from "../errors.ts";
import {
  clampLimit,
  type JsonObject,
  type PendingChangeEntity,
  REPO_LIMITS,
  type RecordEntity,
  type RevisionEntity,
  SUBSTRING_MATCH_SCORE,
  type TenantRepos,
  type UnitOfWork,
} from "../ports.ts";

/** `makeUow` is called before every test and must return an empty database (cleanup runs after each test). */
export interface RepoContractHarness {
  uow: UnitOfWork;
  /** Create a user that may own tenant rows; returns its id. */
  seedUser(): Promise<string>;
  cleanup?(): Promise<void>;
}

const uuid = () => globalThis.crypto.randomUUID();

/** Deterministic UUIDs that sort in creation order (prefix avoids clashing with sequentialIds()). */
const orderedId = (n: number) => `c0ffee00-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

class Boom extends Error {}

export function repoContractTests(name: string, makeUow: () => Promise<RepoContractHarness>): void {
  describe(`repository contract: ${name}`, () => {
    let h: RepoContractHarness;
    let alice: string;
    let bob: string;

    beforeEach(async () => {
      h = await makeUow();
      alice = await h.seedUser();
      bob = await h.seedUser();
    });

    afterEach(async () => {
      await h.cleanup?.();
    });

    const as = <T>(userId: string, fn: (repos: TenantRepos) => Promise<T>) => h.uow.forTenant(userId, fn);

    const insertRecord = (
      repos: TenantRepos,
      data: JsonObject,
      opts: { packType?: string; searchText?: string; id?: string } = {},
    ) =>
      repos.records.insert({
        id: opts.id,
        packType: opts.packType ?? "relationships",
        schemaVersion: 1,
        data,
        searchText:
          opts.searchText ??
          Object.values(data)
            .filter((v) => typeof v === "string")
            .join(" "),
      });

    const revisionInput = (record: RecordEntity, overrides: Partial<RevisionEntity> = {}) => ({
      recordId: record.id,
      packType: record.packType,
      operation: "update" as const,
      schemaVersion: 1,
      previousData: { name: "before" },
      newData: { name: "after" },
      previousStatus: "active" as const,
      newStatus: "active" as const,
      actor: "agent" as const,
      actorDetail: "test-client",
      revertsRevisionId: null,
      ...overrides,
    });

    const pendingInput = (recordId: string, overrides: Partial<PendingChangeEntity> = {}) => ({
      packType: "recipes",
      recordId,
      operation: "create" as const,
      payload: { title: "Pad Thai" },
      schemaVersion: 1,
      reason: "capture_mode_suggest" as const,
      actorDetail: "test-client",
      ...overrides,
    });

    describe("records", () => {
      it("insert returns a full entity and findById round-trips it (nested JSON intact)", async () => {
        const data = {
          name: "Sarah Jenkins",
          interests: ["climbing", "jazz"],
          gift_ideas: [{ idea: "Book", purchased: false }],
          nested: { a: { b: 1.5, c: null, d: true } },
        };
        const created = await as(alice, (r) => insertRecord(r, data));
        expect(created).toMatchObject({
          userId: alice,
          packType: "relationships",
          schemaVersion: 1,
          status: "active",
          data,
        });
        expect(typeof created.id).toBe("string");
        expect(created.createdAt).toBeInstanceOf(Date);
        expect(created.updatedAt).toBeInstanceOf(Date);
        const found = await as(alice, (r) => r.records.findById(created.id));
        expect(found).toEqual(created);
      });

      it("insert honours a caller-supplied id (pre-allocated by a pending create)", async () => {
        const id = uuid();
        const created = await as(alice, (r) => insertRecord(r, { name: "X" }, { id }));
        expect(created.id).toBe(id);
        expect((await as(alice, (r) => r.records.findById(id)))?.id).toBe(id);
      });

      it("lockById: same visibility as findById (own active/archived → entity; unknown, malformed, foreign → null)", async () => {
        const mine = await as(alice, (r) => insertRecord(r, { name: "Lock me" }));
        const theirs = await as(bob, (r) => insertRecord(r, { name: "Not yours" }));
        await as(alice, async (r) => {
          expect(await r.records.lockById(mine.id)).toEqual(await r.records.findById(mine.id));
          expect(await r.records.lockById(theirs.id)).toBeNull();
          expect(await r.records.lockById(uuid())).toBeNull();
          expect(await r.records.lockById("not-a-uuid")).toBeNull();
          await r.records.update(mine.id, { status: "archived" });
          expect((await r.records.lockById(mine.id))?.status).toBe("archived");
          // A locked row can still be updated by the same transaction.
          const updated = await r.records.update(mine.id, { data: { name: "Locked" } });
          expect(updated.data).toEqual({ name: "Locked" });
        });
        expect((await as(bob, (r) => r.records.lockById(theirs.id)))?.data).toEqual({ name: "Not yours" });
      });

      it("findById returns null for an unknown id", async () => {
        expect(await as(alice, (r) => r.records.findById(uuid()))).toBeNull();
      });

      it("returned data is a copy: mutating it does not change stored state", async () => {
        const created = await as(alice, (r) => insertRecord(r, { name: "Copy", tags: ["a"] }));
        (created.data.tags as string[]).push("mutated");
        const found = await as(alice, (r) => r.records.findById(created.id));
        expect(found?.data).toEqual({ name: "Copy", tags: ["a"] });
      });

      it("update changes only the given fields and never moves updatedAt backwards", async () => {
        const created = await as(alice, (r) => insertRecord(r, { name: "Old" }));
        const updated = await as(alice, (r) =>
          r.records.update(created.id, { data: { name: "New" }, schemaVersion: 2, searchText: "New" }),
        );
        expect(updated).toMatchObject({
          id: created.id,
          status: "active",
          schemaVersion: 2,
          data: { name: "New" },
        });
        expect(updated.createdAt.getTime()).toBe(created.createdAt.getTime());
        expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
        const archived = await as(alice, (r) => r.records.update(created.id, { status: "archived" }));
        expect(archived).toMatchObject({ status: "archived", data: { name: "New" }, schemaVersion: 2 });
      });

      it("update of a missing record throws RecordNotFoundError", async () => {
        await expect(
          as(alice, (r) => r.records.update(uuid(), { status: "archived" })),
        ).rejects.toBeInstanceOf(RecordNotFoundError);
      });

      it("insert with a taken id throws IdConflictError, identically for own and other tenants' ids", async () => {
        const own = await as(alice, (r) => insertRecord(r, { name: "Mine" }));
        const theirs = await as(bob, (r) => insertRecord(r, { name: "Theirs" }));
        const errors: unknown[] = [];
        for (const id of [own.id, theirs.id]) {
          errors.push(
            await as(alice, (r) => insertRecord(r, { name: "Dup" }, { id })).catch((e: unknown) => e),
          );
        }
        for (const e of errors) expect(e).toBeInstanceOf(IdConflictError);
        expect((errors[0] as Error).message).toBe((errors[1] as Error).message);
        expect((await as(bob, (r) => r.records.findById(theirs.id)))?.data).toEqual({ name: "Theirs" });
        expect((await as(alice, (r) => r.records.findById(own.id)))?.data).toEqual({ name: "Mine" });
      });

      it("findByIdentity: active only, pack-scoped, case-insensitive and trimmed, all fields must match", async () => {
        const sarah = await as(alice, async (r) => {
          const s = await insertRecord(r, { name: "  Sarah Jenkins ", company: "Acme" });
          const archived = await insertRecord(r, { name: "sarah jenkins" });
          await r.records.update(archived.id, { status: "archived" });
          await insertRecord(r, { name: "Sarah Jenkins" }, { packType: "recipes" });
          await insertRecord(r, { name: "Sarah J." });
          return s;
        });
        const hits = await as(alice, (r) =>
          r.records.findByIdentity("relationships", { name: "SARAH jenkins  " }),
        );
        expect(hits.map((x) => x.id)).toEqual([sarah.id]);
        const both = await as(alice, (r) =>
          r.records.findByIdentity("relationships", { name: "sarah jenkins", company: " acme" }),
        );
        expect(both.map((x) => x.id)).toEqual([sarah.id]);
        const wrongCompany = await as(alice, (r) =>
          r.records.findByIdentity("relationships", { name: "sarah jenkins", company: "Globex" }),
        );
        expect(wrongCompany).toEqual([]);
      });

      it("findByIdentity: only JSON string values match; Unicode whitespace trimmed (JS trim); empty fields → []", async () => {
        const { str, ws } = await as(alice, async (r) => {
          const str = await insertRecord(r, {
            name: "42",
            age: 42,
            flag: true,
            tags: ["x"],
            obj: { a: "x" },
          });
          const ws = await insertRecord(r, { name: "\u00a0\t Ada Lovelace\n\u3000\u2003" });
          return { str, ws };
        });
        const find = (fields: Record<string, string>) =>
          as(alice, (r) => r.records.findByIdentity("relationships", fields));
        expect((await find({ name: "42" })).map((x) => x.id)).toEqual([str.id]);
        expect(await find({ age: "42" })).toEqual([]);
        expect(await find({ flag: "true" })).toEqual([]);
        expect(await find({ tags: "x" })).toEqual([]);
        expect(await find({ tags: '["x"]' })).toEqual([]);
        expect(await find({ obj: '{"a": "x"}' })).toEqual([]);
        expect(await find({ missing: "" })).toEqual([]);
        expect((await find({ name: "ada lovelace" })).map((x) => x.id)).toEqual([ws.id]);
        expect((await find({ name: "\r\n ADA LOVELACE\u202f\ufeff" })).map((x) => x.id)).toEqual([ws.id]);
        expect(await find({ name: "ada  lovelace" })).toEqual([]);
        expect(await find({})).toEqual([]);
      });

      it("countsByPack counts active records per pack", async () => {
        await as(alice, async (r) => {
          await insertRecord(r, { name: "A" });
          await insertRecord(r, { name: "B" });
          const c = await insertRecord(r, { name: "C" });
          await r.records.update(c.id, { status: "archived" });
          await insertRecord(r, { title: "Soup" }, { packType: "recipes" });
        });
        expect(await as(alice, (r) => r.records.countsByPack())).toEqual({ relationships: 2, recipes: 1 });
      });
    });

    describe("records.search", () => {
      beforeEach(async () => {
        await as(alice, async (r) => {
          await insertRecord(
            r,
            { title: "Pad Thai", cuisine: "thai", tags: ["noodles", "quick"], servings: 2 },
            { packType: "recipes", searchText: "Pad Thai thai noodles quick" },
          );
          await insertRecord(
            r,
            { title: "Green Curry", cuisine: "thai", tags: ["spicy"] },
            { packType: "recipes", searchText: "Green Curry thai spicy" },
          );
          const old = await insertRecord(
            r,
            { title: "Old Lasagna", cuisine: "italian", tags: ["baked", "quick"] },
            { packType: "recipes", searchText: "Old Lasagna italian baked quick" },
          );
          await r.records.update(old.id, { status: "archived" });
          await insertRecord(
            r,
            { name: "Noodle Nguyen", relationship_type: "friend" },
            { searchText: "Noodle Nguyen friend" },
          );
        });
      });

      const titles = (rows: Array<{ data: JsonObject }>) =>
        rows.map((x) => String(x.data.title ?? x.data.name)).sort();

      it("defaults to active records across packs", async () => {
        const rows = await as(alice, (r) => r.records.search({}));
        expect(titles(rows)).toEqual(["Green Curry", "Noodle Nguyen", "Pad Thai"]);
        for (const row of rows) expect(typeof row.score).toBe("number");
      });

      it("statuses undefined or [] → active only", async () => {
        const none = await as(alice, (r) => r.records.search({ statuses: [] }));
        expect(titles(none)).toEqual(["Green Curry", "Noodle Nguyen", "Pad Thai"]);
      });

      it("without text every score is 0", async () => {
        const rows = await as(alice, (r) => r.records.search({ text: "   " }));
        expect(rows).toHaveLength(3);
        for (const row of rows) expect(row.score).toBe(0);
      });

      it("filters by statuses and packType", async () => {
        const archived = await as(alice, (r) => r.records.search({ statuses: ["archived"] }));
        expect(titles(archived)).toEqual(["Old Lasagna"]);
        const all = await as(alice, (r) =>
          r.records.search({ packType: "recipes", statuses: ["active", "archived"] }),
        );
        expect(titles(all)).toEqual(["Green Curry", "Old Lasagna", "Pad Thai"]);
        const people = await as(alice, (r) => r.records.search({ packType: "relationships" }));
        expect(titles(people)).toEqual(["Noodle Nguyen"]);
      });

      it("filters use top-level JSON containment: scalar equality and array-contains", async () => {
        const thai = await as(alice, (r) => r.records.search({ filters: { cuisine: "thai" } }));
        expect(titles(thai)).toEqual(["Green Curry", "Pad Thai"]);
        const quick = await as(alice, (r) =>
          r.records.search({ filters: { tags: ["quick"] }, statuses: ["active", "archived"] }),
        );
        expect(titles(quick)).toEqual(["Old Lasagna", "Pad Thai"]);
        const both = await as(alice, (r) => r.records.search({ filters: { tags: ["quick", "noodles"] } }));
        expect(titles(both)).toEqual(["Pad Thai"]);
        const combined = await as(alice, (r) =>
          r.records.search({ filters: { cuisine: "thai", servings: 2 } }),
        );
        expect(titles(combined)).toEqual(["Pad Thai"]);
        const none = await as(alice, (r) => r.records.search({ filters: { cuisine: "french" } }));
        expect(none).toEqual([]);
      });

      it("text matches search text case-insensitively and scores matches above zero", async () => {
        const rows = await as(alice, (r) => r.records.search({ text: "CURRY" }));
        expect(titles(rows)).toEqual(["Green Curry"]);
        expect(rows[0]?.score).toBeGreaterThan(0);
        const substring = await as(alice, (r) => r.records.search({ text: "noodle" }));
        expect(titles(substring)).toEqual(["Noodle Nguyen", "Pad Thai"]);
        const combined = await as(alice, (r) =>
          r.records.search({ text: "thai", packType: "recipes", filters: { tags: ["spicy"] } }),
        );
        expect(titles(combined)).toEqual(["Green Curry"]);
        expect(await as(alice, (r) => r.records.search({ text: "zzzunmatched" }))).toEqual([]);
      });

      it("whole-word matches score above substring-only matches (0.1); order is score, updatedAt, id desc", async () => {
        // Separate pack so the shared fixtures do not interfere. Ids ascend in insertion order, so
        // (updatedAt, id) desc is the reverse insertion order in every adapter (also with a frozen clock).
        const ids = await as(alice, async (r) => {
          const add = (n: number, searchText: string) =>
            insertRecord(r, { title: searchText }, { packType: "scoring", searchText, id: orderedId(n) });
          const a = await add(1, "Pad Thai with tofu"); // token "thai"
          const b = await add(2, "Thailand trip notes"); // substring only ("thai" inside "thailand")
          const c = await add(3, "Green curry, thai style"); // token "thai"
          const d = await add(4, "Lasagna"); // no match
          const e = await add(5, "Mythaical spelling"); // substring only
          return { a: a.id, b: b.id, c: c.id, d: d.id, e: e.id };
        });
        const rows = await as(alice, (r) => r.records.search({ packType: "scoring", text: "Thai" }));
        expect(rows.map((x) => x.id)).toEqual([ids.c, ids.a, ids.e, ids.b]);
        const [c, a, e, b] = rows.map((x) => x.score) as [number, number, number, number];
        expect(c).toBe(a);
        expect(c).toBeGreaterThan(SUBSTRING_MATCH_SCORE);
        expect(c).toBeLessThanOrEqual(SUBSTRING_MATCH_SCORE + 1);
        expect(e).toBeCloseTo(SUBSTRING_MATCH_SCORE, 10);
        expect(b).toBeCloseTo(SUBSTRING_MATCH_SCORE, 10);

        // Multi-word: all tokens as words (any order) beat a substring-only match of the whole phrase.
        const multi = await as(alice, async (r) => {
          const words = await insertRecord(
            r,
            { title: "w" },
            { packType: "multi", searchText: "thai food, pad style", id: orderedId(10) },
          );
          const phrase = await insertRecord(
            r,
            { title: "p" },
            { packType: "multi", searchText: "Pad Thailand", id: orderedId(11) },
          );
          await insertRecord(
            r,
            { title: "x" },
            { packType: "multi", searchText: "pad only", id: orderedId(12) },
          );
          return { words: words.id, phrase: phrase.id };
        });
        const multiRows = await as(alice, (r) => r.records.search({ packType: "multi", text: "pad thai" }));
        expect(multiRows.map((x) => x.id)).toEqual([multi.words, multi.phrase]);
        expect(multiRows[0]?.score).toBeGreaterThan(SUBSTRING_MATCH_SCORE);
        expect(multiRows[1]?.score).toBeCloseTo(SUBSTRING_MATCH_SCORE, 10);
      });

      it("limit defaults to 20 and is clamped to 1..50", async () => {
        await as(alice, async (r) => {
          for (let i = 0; i < 52; i++) await insertRecord(r, { name: `Bulk ${i}` }, { packType: "bulk" });
        });
        expect(await as(alice, (r) => r.records.search({ packType: "bulk" }))).toHaveLength(20);
        expect(await as(alice, (r) => r.records.search({ packType: "bulk", limit: 500 }))).toHaveLength(50);
        expect(await as(alice, (r) => r.records.search({ packType: "bulk", limit: 0 }))).toHaveLength(1);
        expect(await as(alice, (r) => r.records.search({ packType: "bulk", limit: 7 }))).toHaveLength(7);
      });
    });

    describe("records.listActive", () => {
      it("returns every active record of the pack (no 100-row page), newest first, only the tenant's", async () => {
        await as(alice, async (r) => {
          for (let i = 0; i < 130; i++) {
            const rec = await insertRecord(r, { name: `A${i}` });
            if (i % 10 === 0) await r.records.update(rec.id, { status: "archived" });
          }
          await insertRecord(r, { title: "other pack" }, { packType: "recipes" });
        });
        await as(bob, (r) => insertRecord(r, { name: "Bob's friend" }));
        const all = await as(alice, (r) => r.records.listActive({ packType: "relationships" }));
        expect(all.truncated).toBe(false);
        expect(all.items).toHaveLength(117);
        expect(all.items.every((x) => x.status === "active" && x.packType === "relationships")).toBe(true);
        expect(all.items.every((x) => x.userId === alice)).toBe(true);
        for (let i = 1; i < all.items.length; i++) {
          const a = all.items[i - 1] as RecordEntity;
          const b = all.items[i] as RecordEntity;
          expect(a.updatedAt.getTime()).toBeGreaterThanOrEqual(b.updatedAt.getTime());
        }
        const few = await as(alice, (r) => r.records.listActive({ packType: "relationships", limit: 5 }));
        expect(few.items).toHaveLength(5);
        expect(few.truncated).toBe(true);
        expect(REPO_LIMITS.activeRecords.max).toBeGreaterThanOrEqual(5000);
      });
    });

    describe("records.list", () => {
      it("list and listActive narrow by top-level JSON containment (one kind of a pack)", async () => {
        await as(alice, async (r) => {
          await insertRecord(r, { title: "Pad Thai", cuisine: "thai" }, { packType: "recipes" });
          await insertRecord(r, { title: "Ragù", cuisine: "italian" }, { packType: "recipes" });
          await insertRecord(r, { title: "Green Curry", cuisine: "thai" }, { packType: "recipes" });
        });
        const page = await as(alice, (r) =>
          r.records.list({ packType: "recipes", filters: { cuisine: "thai" } }),
        );
        expect(page.items.map((x) => x.data.title).sort()).toEqual(["Green Curry", "Pad Thai"]);
        const active = await as(alice, (r) =>
          r.records.listActive({ packType: "recipes", filters: { cuisine: "italian" } }),
        );
        expect(active.items.map((x) => x.data.title)).toEqual(["Ragù"]);
        const none = await as(alice, (r) =>
          r.records.list({ packType: "recipes", filters: { cuisine: "thai", title: "x" } }),
        );
        expect(none.items).toEqual([]);
      });

      it("pages with keyset cursors over (updatedAt, id) desc, covering every row exactly once", async () => {
        await as(alice, async (r) => {
          for (let i = 0; i < 7; i++) await insertRecord(r, { name: `P${i}` });
          await insertRecord(r, { title: "other pack" }, { packType: "recipes" });
        });
        await as(alice, async (r) => {
          for (let i = 0; i < 3; i++) await insertRecord(r, { name: `Later${i}` });
        });
        const seen: RecordEntity[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 10; page++) {
          const res = await as(alice, (r) => r.records.list({ packType: "relationships", limit: 3, cursor }));
          expect(res.items.length).toBeLessThanOrEqual(3);
          seen.push(...res.items);
          if (!res.nextCursor) break;
          cursor = res.nextCursor;
        }
        expect(seen).toHaveLength(10);
        expect(new Set(seen.map((x) => x.id)).size).toBe(10);
        // Newest first. Only millisecond order is asserted: adapters may store finer precision.
        for (let i = 1; i < seen.length; i++) {
          const a = seen[i - 1] as RecordEntity;
          const b = seen[i] as RecordEntity;
          expect(a.updatedAt.getTime()).toBeGreaterThanOrEqual(b.updatedAt.getTime());
        }
        expect(seen.every((x) => x.packType === "relationships")).toBe(true);
      });

      it("status undefined lists every status; limit defaults to 50, clamped to 1..100", async () => {
        await as(alice, async (r) => {
          for (let i = 0; i < 101; i++) {
            const rec = await insertRecord(r, { name: `L${i}` });
            if (i % 2 === 0) await r.records.update(rec.id, { status: "archived" });
          }
        });
        const list = (limit?: number) =>
          as(alice, (r) =>
            r.records.list({ packType: "relationships", ...(limit === undefined ? {} : { limit }) }),
          );
        const page = await list();
        expect(page.items).toHaveLength(REPO_LIMITS.recordsList.default);
        expect(page.nextCursor).not.toBeNull();
        const max = await list(1000);
        expect(max.items).toHaveLength(REPO_LIMITS.recordsList.max);
        expect(new Set(max.items.map((x) => x.status))).toEqual(new Set(["active", "archived"]));
        expect((await list(0)).items).toHaveLength(1);
        expect((await list(-5)).items).toHaveLength(1);
        expect((await list(2.9)).items).toHaveLength(2);
      });

      it("a malformed or tampered cursor throws InvalidCursorError; '' means the first page", async () => {
        await as(alice, async (r) => {
          for (let i = 0; i < 3; i++) await insertRecord(r, { name: `C${i}` });
        });
        const id = uuid();
        const bad = [
          "garbage",
          "%%%",
          b64(["2026-13-45T99:99:99.000000Z", id]),
          b64(["2026-02-30T00:00:00.000000Z", id]),
          b64(["2026-01-01 00:00:00", id]),
          b64(["2026-01-01T00:00:00.000000Z", "not-a-uuid"]),
          b64(["2026-01-01T00:00:00.000000Z", id, "extra"]),
          b64({ updatedAt: "2026-01-01T00:00:00.000000Z", id }),
          b64([1, 2]),
        ];
        for (const cursor of bad) {
          await expect(
            as(alice, (r) => r.records.list({ packType: "relationships", cursor })),
          ).rejects.toBeInstanceOf(InvalidCursorError);
        }
        const first = await as(alice, (r) =>
          r.records.list({ packType: "relationships", cursor: "", limit: 2 }),
        );
        expect(first.items).toHaveLength(2);
        const rest = await as(alice, (r) =>
          r.records.list({ packType: "relationships", cursor: first.nextCursor ?? "", limit: 2 }),
        );
        expect(rest.items).toHaveLength(1);
      });

      it("returns nextCursor null on the last page and filters by status", async () => {
        await as(alice, async (r) => {
          const a = await insertRecord(r, { name: "A" });
          await insertRecord(r, { name: "B" });
          await r.records.update(a.id, { status: "archived" });
        });
        const archived = await as(alice, (r) =>
          r.records.list({ packType: "relationships", status: "archived", limit: 5 }),
        );
        expect(archived.items.map((x) => x.data.name)).toEqual(["A"]);
        expect(archived.nextCursor).toBeNull();
        const active = await as(alice, (r) =>
          r.records.list({ packType: "relationships", status: "active", limit: 1 }),
        );
        expect(active.items.map((x) => x.data.name)).toEqual(["B"]);
        expect(active.nextCursor).toBeNull();
      });
    });

    describe("revisions", () => {
      it("insert assigns id, seq, userId, createdAt; findById round-trips", async () => {
        const rev = await as(alice, async (r) => {
          const rec = await insertRecord(r, { name: "A" });
          return r.revisions.insert(
            revisionInput(rec, { operation: "create", previousData: null, previousStatus: null }),
          );
        });
        expect(rev).toMatchObject({
          userId: alice,
          operation: "create",
          previousData: null,
          previousStatus: null,
          approvedVia: null,
        });
        expect(typeof rev.id).toBe("string");
        expect(Number.isInteger(rev.seq)).toBe(true);
        expect(rev.createdAt).toBeInstanceOf(Date);
        expect(await as(alice, (r) => r.revisions.findById(rev.id))).toEqual(rev);
        expect(await as(alice, (r) => r.revisions.findById(uuid()))).toBeNull();
      });

      it("approvedVia round-trips ('dashboard' | 'chat'); omitted → null", async () => {
        const revs = await as(alice, async (r) => {
          const rec = await insertRecord(r, { name: "A" });
          return [
            await r.revisions.insert({ ...revisionInput(rec), approvedVia: "dashboard" }),
            await r.revisions.insert({ ...revisionInput(rec), approvedVia: "chat" }),
            await r.revisions.insert({ ...revisionInput(rec), approvedVia: null }),
          ];
        });
        expect(revs.map((x) => x.approvedVia)).toEqual(["dashboard", "chat", null]);
        for (const rev of revs) expect(await as(alice, (r) => r.revisions.findById(rev.id))).toEqual(rev);
      });

      it("orders by seq, newest first, even for revisions written in one transaction", async () => {
        const { rec, revs } = await as(alice, async (r) => {
          const rec = await insertRecord(r, { name: "A" });
          const other = await insertRecord(r, { name: "B" });
          const revs: RevisionEntity[] = [];
          for (let i = 0; i < 4; i++) {
            revs.push(await r.revisions.insert(revisionInput(rec, { newData: { name: `v${i}` } })));
          }
          await r.revisions.insert(revisionInput(other));
          return { rec, revs };
        });
        for (let i = 1; i < revs.length; i++) {
          expect((revs[i] as RevisionEntity).seq).toBeGreaterThan((revs[i - 1] as RevisionEntity).seq);
        }
        const listed = await as(alice, (r) => r.revisions.listForRecord(rec.id));
        expect(listed.map((x) => x.id)).toEqual([...revs].reverse().map((x) => x.id));
        const limited = await as(alice, (r) => r.revisions.listForRecord(rec.id, 2));
        expect(limited.map((x) => x.newData)).toEqual([{ name: "v3" }, { name: "v2" }]);
        expect((await as(alice, (r) => r.revisions.latestForRecord(rec.id)))?.id).toBe(revs[3]?.id);
        expect(await as(alice, (r) => r.revisions.latestForRecord(uuid()))).toBeNull();
        expect(await as(alice, (r) => r.revisions.countForRecord(rec.id))).toBe(4);
        expect(
          await as(alice, (r) => r.revisions.countForRecord(rec.id, (revs[1] as RevisionEntity).seq)),
        ).toBe(2);
        expect(await as(alice, (r) => r.revisions.countForRecord(uuid()))).toBe(0);
        expect(await as(alice, (r) => r.revisions.countForRecord("not-a-uuid"))).toBe(0);
        expect(await as(bob, (r) => r.revisions.countForRecord(rec.id))).toBe(0);
      });

      it("listForRecord limit default 50 / max 500; listRecent default 20 / max 200", async () => {
        const rec = await as(alice, async (r) => {
          const rec = await insertRecord(r, { name: "Busy" });
          for (let i = 0; i < 501; i++) await r.revisions.insert(revisionInput(rec, { newData: { i } }));
          return rec;
        });
        const lengths = await as(alice, async (r) => [
          (await r.revisions.listForRecord(rec.id)).length,
          (await r.revisions.listForRecord(rec.id, 10_000)).length,
          (await r.revisions.listForRecord(rec.id, 0)).length,
          (await r.revisions.listRecent()).length,
          (await r.revisions.listRecent(10_000)).length,
        ]);
        expect(lengths).toEqual([
          REPO_LIMITS.revisionsForRecord.default,
          REPO_LIMITS.revisionsForRecord.max,
          1,
          REPO_LIMITS.revisionsRecent.default,
          REPO_LIMITS.revisionsRecent.max,
        ]);
      });

      it("listRecent spans records, newest first", async () => {
        const ids = await as(alice, async (r) => {
          const a = await insertRecord(r, { name: "A" });
          const b = await insertRecord(r, { name: "B" });
          const r1 = await r.revisions.insert(revisionInput(a));
          const r2 = await r.revisions.insert(revisionInput(b));
          const r3 = await r.revisions.insert(revisionInput(a));
          return [r3.id, r2.id, r1.id];
        });
        expect((await as(alice, (r) => r.revisions.listRecent(10))).map((x) => x.id)).toEqual(ids);
        expect((await as(alice, (r) => r.revisions.listRecent(2))).map((x) => x.id)).toEqual(ids.slice(0, 2));
      });
    });

    describe("pending changes", () => {
      it("insert defaults status pending, failure null, resolvedAt null; findById round-trips", async () => {
        const recordId = uuid();
        const p = await as(alice, (r) => r.pending.insert(pendingInput(recordId)));
        expect(p).toMatchObject({
          userId: alice,
          recordId,
          operation: "create",
          payload: { title: "Pad Thai" },
          status: "pending",
          failure: null,
          resolvedAt: null,
          reason: "capture_mode_suggest",
        });
        expect(p.createdAt).toBeInstanceOf(Date);
        expect(await as(alice, (r) => r.pending.findById(p.id))).toEqual(p);
        expect(await as(alice, (r) => r.pending.findById(uuid()))).toBeNull();
      });

      it("list is newest first with status/packType filters; listPendingForRecord is oldest first, pending only", async () => {
        const recordId = uuid();
        const first = await as(alice, (r) => r.pending.insert(pendingInput(recordId)));
        const second = await as(alice, (r) =>
          r.pending.insert(pendingInput(recordId, { operation: "update", payload: { rating: 5 } })),
        );
        const third = await as(alice, (r) =>
          r.pending.insert(pendingInput(uuid(), { packType: "relationships", payload: { name: "Z" } })),
        );
        await as(alice, (r) => r.pending.resolve(first.id, "rejected"));

        expect((await as(alice, (r) => r.pending.list({}))).map((p) => p.id)).toEqual([
          third.id,
          second.id,
          first.id,
        ]);
        expect((await as(alice, (r) => r.pending.list({ status: "pending" }))).map((p) => p.id)).toEqual([
          third.id,
          second.id,
        ]);
        expect((await as(alice, (r) => r.pending.list({ packType: "recipes" }))).map((p) => p.id)).toEqual([
          second.id,
          first.id,
        ]);
        expect(await as(alice, (r) => r.pending.list({ limit: 1 }))).toHaveLength(1);
        const forRecord = await as(alice, (r) => r.pending.listPendingForRecord(recordId));
        expect(forRecord.map((p) => p.id)).toEqual([second.id]);
        expect(await as(alice, (r) => r.pending.countPending())).toBe(2);
      });

      it("orders by insertion even when created in one transaction (identical timestamps)", async () => {
        const recordId = uuid();
        const ids = await as(alice, async (r) => {
          const out: string[] = [];
          for (let i = 0; i < 6; i++) {
            out.push(
              (await r.pending.insert(pendingInput(recordId, { operation: "update", payload: { i } }))).id,
            );
          }
          return out;
        });
        expect((await as(alice, (r) => r.pending.listPendingForRecord(recordId))).map((p) => p.id)).toEqual(
          ids,
        );
        expect((await as(alice, (r) => r.pending.list({}))).map((p) => p.id)).toEqual([...ids].reverse());
      });

      it("list order oldest + after keyset paging (both orders); unknown / foreign / malformed after → []", async () => {
        const ids = await as(alice, async (r) => {
          const out: string[] = [];
          for (let i = 0; i < 5; i++) out.push((await r.pending.insert(pendingInput(uuid()))).id);
          return out;
        });
        const list = (q: Parameters<TenantRepos["pending"]["list"]>[0], userId = alice) =>
          as(userId, (r) => r.pending.list(q)).then((x) => x.map((p) => p.id));
        expect(await list({ order: "oldest" })).toEqual(ids);
        expect(await list({ order: "oldest", limit: 2 })).toEqual(ids.slice(0, 2));
        expect(await list({ order: "oldest", after: ids[1], limit: 2 })).toEqual(ids.slice(2, 4));
        expect(await list({ order: "oldest", after: ids[4] })).toEqual([]);
        expect(await list({ after: ids[2] })).toEqual([ids[1], ids[0]]);
        await as(alice, (r) => r.pending.resolve(ids[3] as string, "approved"));
        expect(await list({ order: "oldest", status: "pending", after: ids[0] })).toEqual([
          ids[1],
          ids[2],
          ids[4],
        ]);
        // The cursor row itself may be resolved already: paging still continues after it.
        expect(await list({ order: "oldest", status: "pending", after: ids[3] })).toEqual([ids[4]]);
        expect(await list({ order: "oldest", after: uuid() })).toEqual([]);
        expect(await list({ order: "oldest", after: "nope" })).toEqual([]);
        expect(await list({ order: "oldest", after: ids[0] }, bob)).toEqual([]);
      });

      it("listPendingForRecord returns several pending changes oldest first", async () => {
        const recordId = uuid();
        const a = await as(alice, (r) =>
          r.pending.insert(pendingInput(recordId, { operation: "update", payload: { a: 1 } })),
        );
        const b = await as(alice, (r) =>
          r.pending.insert(pendingInput(recordId, { operation: "update", payload: { b: 2 } })),
        );
        expect((await as(alice, (r) => r.pending.listPendingForRecord(recordId))).map((p) => p.id)).toEqual([
          a.id,
          b.id,
        ]);
      });

      it("list limit defaults to 50, max 200", async () => {
        await as(alice, async (r) => {
          for (let i = 0; i < 201; i++) await r.pending.insert(pendingInput(uuid()));
        });
        expect(await as(alice, (r) => r.pending.list({}))).toHaveLength(REPO_LIMITS.pendingList.default);
        expect(await as(alice, (r) => r.pending.list({ limit: 10_000 }))).toHaveLength(
          REPO_LIMITS.pendingList.max,
        );
      });

      it("resolve only transitions a pending change: a second resolve throws StaleStateError and changes nothing", async () => {
        const p = await as(alice, (r) => r.pending.insert(pendingInput(uuid())));
        const approved = await as(alice, (r) => r.pending.resolve(p.id, "approved"));
        for (const [status, failure] of [
          ["approved", undefined],
          ["rejected", undefined],
          ["failed", [{ path: "/x" }]],
        ] as const) {
          await expect(as(alice, (r) => r.pending.resolve(p.id, status, failure))).rejects.toBeInstanceOf(
            StaleStateError,
          );
        }
        expect(await as(alice, (r) => r.pending.findById(p.id))).toEqual(approved);
        await expect(as(alice, (r) => r.pending.resolve(uuid(), "approved"))).rejects.toBeInstanceOf(
          RecordNotFoundError,
        );
        await expect(as(alice, (r) => r.pending.resolve("not-a-uuid", "approved"))).rejects.toBeInstanceOf(
          RecordNotFoundError,
        );
      });

      it("resolve sets status, failure and resolvedAt", async () => {
        const p = await as(alice, (r) => r.pending.insert(pendingInput(uuid())));
        const failure = [{ path: "/title", code: "too_small", message: "Too short" }];
        const resolved = await as(alice, (r) => r.pending.resolve(p.id, "failed", failure));
        expect(resolved).toMatchObject({ id: p.id, status: "failed", failure });
        expect(resolved.resolvedAt).toBeInstanceOf(Date);
        const approved = await as(alice, async (r) => {
          const q = await r.pending.insert(pendingInput(uuid()));
          return r.pending.resolve(q.id, "approved");
        });
        expect(approved).toMatchObject({ status: "approved", failure: null });
        expect(await as(alice, (r) => r.pending.countPending())).toBe(0);
      });
    });

    describe("view configs and pack settings", () => {
      it("view config get/upsert/remove", async () => {
        expect(await as(alice, (r) => r.viewConfigs.get("recipes"))).toBeNull();
        await as(alice, (r) => r.viewConfigs.upsert("recipes", { collection: { default_layout: "table" } }));
        await as(alice, (r) => r.viewConfigs.upsert("recipes", { collection: { default_layout: "cards" } }));
        expect(await as(alice, (r) => r.viewConfigs.get("recipes"))).toEqual({
          collection: { default_layout: "cards" },
        });
        await as(alice, (r) => r.viewConfigs.remove("recipes"));
        expect(await as(alice, (r) => r.viewConfigs.get("recipes"))).toBeNull();
        await as(alice, (r) => r.viewConfigs.remove("recipes"));
      });

      it("pack settings: get null when unset, partial upserts keep other fields, listAll", async () => {
        expect(await as(alice, (r) => r.packSettings.get("recipes"))).toBeNull();
        await as(alice, (r) => r.packSettings.upsert("recipes", { captureMode: "auto" }));
        expect(await as(alice, (r) => r.packSettings.get("recipes"))).toEqual({
          enabled: true,
          captureMode: "auto",
        });
        await as(alice, (r) => r.packSettings.upsert("recipes", { enabled: false }));
        expect(await as(alice, (r) => r.packSettings.get("recipes"))).toEqual({
          enabled: false,
          captureMode: "auto",
        });
        await as(alice, (r) => r.packSettings.upsert("recipes", { captureMode: null }));
        await as(alice, (r) => r.packSettings.upsert("relationships", { enabled: true }));
        expect(await as(alice, (r) => r.packSettings.listAll())).toEqual({
          recipes: { enabled: false, captureMode: null },
          relationships: { enabled: true, captureMode: null },
        });
      });
    });

    describe("user settings", () => {
      it("get returns the defaults (allowChatApprovals: false) when nothing is stored", async () => {
        expect(await as(alice, (r) => r.userSettings.get())).toEqual({ allowChatApprovals: false });
      });

      it("update changes only the given keys, returns and persists the result", async () => {
        expect(await as(alice, (r) => r.userSettings.update({ allowChatApprovals: true }))).toEqual({
          allowChatApprovals: true,
        });
        expect(await as(alice, (r) => r.userSettings.get())).toEqual({ allowChatApprovals: true });
        expect(await as(alice, (r) => r.userSettings.update({}))).toEqual({ allowChatApprovals: true });
        expect(await as(alice, (r) => r.userSettings.update({ allowChatApprovals: false }))).toEqual({
          allowChatApprovals: false,
        });
        expect(await as(alice, (r) => r.userSettings.get())).toEqual({ allowChatApprovals: false });
      });

      it("update({}) on a tenant without a row returns the defaults", async () => {
        expect(await as(alice, (r) => r.userSettings.update({}))).toEqual({ allowChatApprovals: false });
      });

      it("is per tenant", async () => {
        await as(alice, (r) => r.userSettings.update({ allowChatApprovals: true }));
        expect(await as(bob, (r) => r.userSettings.get())).toEqual({ allowChatApprovals: false });
        expect(await as(alice, (r) => r.userSettings.get())).toEqual({ allowChatApprovals: true });
      });

      it("is rolled back with the transaction", async () => {
        await expect(
          as(alice, async (r) => {
            await r.userSettings.update({ allowChatApprovals: true });
            throw new Boom("boom");
          }),
        ).rejects.toThrow("boom");
        expect(await as(alice, (r) => r.userSettings.get())).toEqual({ allowChatApprovals: false });
      });
    });

    describe("tenant isolation", () => {
      it("another tenant cannot see, find, count, list, search or update records", async () => {
        const rec = await as(alice, (r) =>
          insertRecord(r, { name: "Secret Sam" }, { searchText: "Secret Sam" }),
        );
        await as(bob, async (r) => {
          expect(await r.records.findById(rec.id)).toBeNull();
          expect(await r.records.findByIdentity("relationships", { name: "secret sam" })).toEqual([]);
          expect(await r.records.search({ text: "secret" })).toEqual([]);
          expect(await r.records.search({ filters: { name: "Secret Sam" } })).toEqual([]);
          expect((await r.records.list({ packType: "relationships" })).items).toEqual([]);
          expect(await r.records.countsByPack()).toEqual({});
        });
        await expect(as(bob, (r) => r.records.update(rec.id, { status: "archived" }))).rejects.toBeInstanceOf(
          RecordNotFoundError,
        );
        expect((await as(alice, (r) => r.records.findById(rec.id)))?.status).toBe("active");
      });

      it("another tenant cannot see revisions, pending changes, view configs or settings", async () => {
        const { rev, pending } = await as(alice, async (r) => {
          const rec = await insertRecord(r, { name: "A" });
          const rev = await r.revisions.insert(revisionInput(rec));
          const pending = await r.pending.insert(pendingInput(rec.id));
          await r.viewConfigs.upsert("relationships", { collection: { default_layout: "table" } });
          await r.packSettings.upsert("relationships", { enabled: false });
          return { rev, pending };
        });
        await as(bob, async (r) => {
          expect(await r.revisions.findById(rev.id)).toBeNull();
          expect(await r.revisions.listForRecord(rev.recordId)).toEqual([]);
          expect(await r.revisions.latestForRecord(rev.recordId)).toBeNull();
          expect(await r.revisions.listRecent()).toEqual([]);
          expect(await r.pending.findById(pending.id)).toBeNull();
          expect(await r.pending.list({})).toEqual([]);
          expect(await r.pending.listPendingForRecord(pending.recordId)).toEqual([]);
          expect(await r.pending.countPending()).toBe(0);
          expect(await r.viewConfigs.get("relationships")).toBeNull();
          expect(await r.packSettings.get("relationships")).toBeNull();
          expect(await r.packSettings.listAll()).toEqual({});
        });
        await expect(as(bob, (r) => r.pending.resolve(pending.id, "approved"))).rejects.toBeInstanceOf(
          RecordNotFoundError,
        );
        expect((await as(alice, (r) => r.pending.findById(pending.id)))?.status).toBe("pending");
      });

      it("same pack type keeps separate per-tenant view configs and settings", async () => {
        await as(alice, (r) => r.viewConfigs.upsert("recipes", { v: "alice" }));
        await as(bob, (r) => r.viewConfigs.upsert("recipes", { v: "bob" }));
        await as(bob, (r) => r.packSettings.upsert("recipes", { captureMode: "explicit" }));
        expect(await as(alice, (r) => r.viewConfigs.get("recipes"))).toEqual({ v: "alice" });
        expect(await as(bob, (r) => r.viewConfigs.get("recipes"))).toEqual({ v: "bob" });
        expect(await as(alice, (r) => r.packSettings.get("recipes"))).toBeNull();
        await as(bob, (r) => r.viewConfigs.remove("recipes"));
        expect(await as(alice, (r) => r.viewConfigs.get("recipes"))).toEqual({ v: "alice" });
      });
    });

    describe("media", () => {
      const t0 = new Date("2026-03-01T10:00:00.000Z");
      const at = (ms: number) => new Date(t0.getTime() + ms);
      const mediaInput = (overrides: Partial<{ id: string; bytes: number; createdAt: Date }> = {}) => {
        const id = overrides.id ?? uuid();
        return {
          id,
          keys: { s: `u/x/${id}/s.webp`, m: `u/x/${id}/m.webp`, l: `u/x/${id}/l.webp` },
          contentType: "image/webp",
          bytes: overrides.bytes ?? 1000,
          width: 1600,
          height: 1067,
          createdAt: overrides.createdAt ?? t0,
        };
      };

      it("insert → uploading; markReady; attach / detach; round trip of every field", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const input = mediaInput({ bytes: 4321 });
        const inserted = await as(alice, (r) => r.media.insert(input));
        expect(inserted).toEqual({
          ...input,
          userId: alice,
          recordId: null,
          status: "uploading",
          attachedAt: null,
          detachedAt: null,
        });
        await as(alice, (r) =>
          r.media.recordProcessed(input.id, {
            contentType: "image/webp",
            bytes: 4321,
            width: 1600,
            height: 1067,
          }),
        );
        // Not `ready` yet: cannot be attached.
        expect(await as(alice, (r) => r.media.attach(input.id, rec.id, at(500)))).toBe(false);
        await as(alice, (r) => r.media.markReady(input.id));
        expect(await as(alice, (r) => r.media.attach(input.id, rec.id, at(1000)))).toBe(true);
        expect(await as(alice, (r) => r.media.findById(input.id))).toMatchObject({
          status: "ready",
          recordId: rec.id,
          attachedAt: at(1000),
          detachedAt: null,
        });
        await as(alice, (r) => r.media.detach(input.id, at(2000)));
        expect((await as(alice, (r) => r.media.findById(input.id)))?.detachedAt).toEqual(at(2000));
        // Re-attaching keeps the first attachedAt and recordId, clears detachedAt.
        await as(alice, (r) => r.media.attach(input.id, rec.id, at(3000)));
        expect(await as(alice, (r) => r.media.findById(input.id))).toMatchObject({
          attachedAt: at(1000),
          detachedAt: null,
        });
      });

      it("detach is a no-op on unattached rows; markReady throws unless uploading; attach is conditional", async () => {
        const input = mediaInput();
        await as(alice, (r) => r.media.insert(input));
        await as(alice, (r) => r.media.detach(input.id, at(1)));
        expect((await as(alice, (r) => r.media.findById(input.id)))?.detachedAt).toBeNull();
        await expect(as(alice, (r) => r.media.markReady(uuid()))).rejects.toBeInstanceOf(RecordNotFoundError);
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const other = await as(alice, (r) => insertRecord(r, { name: "Other dish" }));
        expect(await as(alice, (r) => r.media.attach(uuid(), rec.id, t0))).toBe(false);
        expect(await as(alice, (r) => r.media.attach("not-a-uuid", rec.id, t0))).toBe(false);
        await as(alice, (r) => r.media.markReady(input.id));
        await expect(as(alice, (r) => r.media.markReady(input.id))).rejects.toBeInstanceOf(
          RecordNotFoundError,
        );
        await expect(
          as(alice, (r) =>
            r.media.recordProcessed(input.id, { contentType: "image/webp", bytes: 1, width: 1, height: 1 }),
          ),
        ).rejects.toBeInstanceOf(RecordNotFoundError);
        // One photo, one record: a second record cannot take it; the same record may re-attach.
        expect(await as(alice, (r) => r.media.attach(input.id, rec.id, t0))).toBe(true);
        expect(await as(alice, (r) => r.media.attach(input.id, other.id, t0))).toBe(false);
        expect(await as(alice, (r) => r.media.attach(input.id, rec.id, at(5)))).toBe(true);
        expect((await as(alice, (r) => r.media.findById(input.id)))?.recordId).toBe(rec.id);
        // Once marked deleting (GC), it can no longer be attached.
        await as(alice, (r) => r.media.markDeleting([input.id]));
        expect(await as(alice, (r) => r.media.attach(input.id, rec.id, at(6)))).toBe(false);
        expect(await as(alice, (r) => r.media.findById("not-a-uuid"))).toBeNull();
      });

      it("objectless rows: not GC candidates, kept for the rate count, dropped in bulk after a cut-off", async () => {
        const old = mediaInput({ createdAt: at(-120_000) });
        const recent = mediaInput({ createdAt: at(-10_000) });
        const withObjects = mediaInput({ createdAt: at(-120_000) });
        await as(alice, async (r) => {
          for (const m of [old, recent, withObjects]) await r.media.insert(m);
          await r.media.markObjectless([old.id, recent.id]);
          await r.media.markDeleting([withObjects.id]);
        });
        expect(await as(alice, (r) => r.media.findById(old.id))).toMatchObject({
          status: "deleting",
          bytes: 0,
        });
        expect(await as(alice, (r) => r.media.countCreatedSince(at(-60_000)))).toBe(1);
        const gc = await as(alice, (r) =>
          r.media.listGcCandidates({ uploadsBefore: at(-1e9), detachedBefore: at(-1e9), limit: 10 }),
        );
        expect(gc.map((m) => m.id)).toEqual([withObjects.id]);
        expect(await as(bob, (r) => r.media.removeObjectless(at(0)))).toBe(0);
        expect(await as(alice, (r) => r.media.removeObjectless(at(-60_000)))).toBe(1);
        expect(new Set((await as(alice, (r) => r.media.listAll())).map((m) => m.id))).toEqual(
          new Set([recent.id, withObjects.id]),
        );
      });

      it("markCollectable re-checks the GC predicate and returns only the ids it marked", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const unsaved = mediaInput({ createdAt: at(-2 * 3_600_000) });
        const saved = mediaInput({ createdAt: at(-2 * 3_600_000) });
        const held = mediaInput({ createdAt: at(-2 * 3_600_000) });
        const undone = mediaInput({ createdAt: at(-2 * 3_600_000) });
        await as(alice, async (r) => {
          for (const m of [unsaved, saved, held, undone]) {
            await r.media.insert(m);
            await r.media.markReady(m.id);
          }
          await r.media.attach(held.id, rec.id, at(-3_600_000));
          await r.media.attach(undone.id, rec.id, at(-3_600_000));
          await r.media.detach(held.id, at(-1000));
          await r.media.detach(undone.id, at(-1000));
        });
        const cutoffs = { uploadsBefore: at(-60_000), detachedBefore: at(0) };
        const listed = await as(alice, (r) => r.media.listGcCandidates({ ...cutoffs, limit: 10 }));
        expect(new Set(listed.map((m) => m.id))).toEqual(new Set([unsaved.id, saved.id, held.id, undone.id]));
        // Meanwhile: a save attaches `saved`, an undo re-attaches `undone`.
        await as(alice, async (r) => {
          await r.media.attach(saved.id, rec.id, at(1));
          await r.media.attach(undone.id, rec.id, at(1));
        });
        const marked = await as(alice, (r) =>
          r.media.markCollectable([...listed.map((m) => m.id), uuid()], cutoffs),
        );
        expect(new Set(marked)).toEqual(new Set([unsaved.id, held.id]));
        expect((await as(alice, (r) => r.media.findById(saved.id)))?.status).toBe("ready");
        expect((await as(alice, (r) => r.media.findById(undone.id)))?.status).toBe("ready");
        expect((await as(alice, (r) => r.media.findById(held.id)))?.status).toBe("deleting");
        // Another tenant marks nothing.
        expect(
          await as(bob, (r) => r.media.markCollectable([saved.id], { ...cutoffs, uploadsBefore: at(1e9) })),
        ).toEqual([]);
      });

      it("usage: used = not held and not deleting; held tracked with the oldest detach", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const [a, b, c, d] = [
          mediaInput({ bytes: 100 }),
          mediaInput({ bytes: 200 }),
          mediaInput({ bytes: 400 }),
          mediaInput({ bytes: 800 }),
        ];
        await as(alice, async (r) => {
          for (const m of [a, b, c, d]) {
            await r.media.insert(m);
            await r.media.markReady(m.id);
          }
          await r.media.attach(b.id, rec.id, t0);
          await r.media.attach(c.id, rec.id, t0);
          await r.media.detach(c.id, at(5000));
          await r.media.markDeleting([d.id]);
        });
        expect(await as(alice, (r) => r.media.usage())).toEqual({
          usedBytes: 300,
          usedCount: 2,
          heldBytes: 400,
          heldCount: 1,
          oldestDetachedAt: at(5000),
          unsavedBytes: 100,
          unsavedCount: 1,
        });
        expect(await as(bob, (r) => r.media.usage())).toEqual({
          usedBytes: 0,
          usedCount: 0,
          heldBytes: 0,
          heldCount: 0,
          oldestDetachedAt: null,
          unsavedBytes: 0,
          unsavedCount: 0,
        });
      });

      it("countCreatedSince, listLargestInUse, listGcCandidates, listAll, remove", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const old = mediaInput({ createdAt: at(-2 * 3_600_000), bytes: 10 });
        const fresh = mediaInput({ createdAt: at(0), bytes: 20 });
        const big = mediaInput({ createdAt: at(-3_600_000), bytes: 900 });
        const held = mediaInput({ createdAt: at(-3_600_000), bytes: 30 });
        await as(alice, async (r) => {
          for (const m of [old, fresh, big, held]) {
            await r.media.insert(m);
            await r.media.markReady(m.id);
          }
          await r.media.attach(big.id, rec.id, t0);
          await r.media.attach(held.id, rec.id, t0);
          await r.media.detach(held.id, at(-1000));
        });
        expect(await as(alice, (r) => r.media.countCreatedSince(at(-3_600_000)))).toBe(3);
        expect((await as(alice, (r) => r.media.listLargestInUse(10))).map((m) => m.id)).toEqual([big.id]);
        const gc = await as(alice, (r) =>
          r.media.listGcCandidates({ uploadsBefore: at(-60_000), detachedBefore: at(0), limit: 10 }),
        );
        expect(gc.map((m) => m.id)).toEqual([old.id, held.id]);
        const gcLimited = await as(alice, (r) =>
          r.media.listGcCandidates({ uploadsBefore: at(-60_000), detachedBefore: at(0), limit: 1 }),
        );
        expect(gcLimited.map((m) => m.id)).toEqual([old.id]);
        await as(alice, (r) => r.media.markDeleting([fresh.id]));
        const withDeleting = await as(alice, (r) =>
          r.media.listGcCandidates({
            uploadsBefore: at(-10 * 3_600_000),
            detachedBefore: at(-10_000),
            limit: 10,
          }),
        );
        expect(withDeleting.map((m) => m.id)).toEqual([fresh.id]);
        expect(new Set((await as(alice, (r) => r.media.listAll())).map((m) => m.id))).toEqual(
          new Set([old.id, fresh.id, big.id, held.id]),
        );
        await as(alice, (r) => r.media.remove([old.id, fresh.id, uuid()]));
        expect((await as(alice, (r) => r.media.listAll())).map((m) => m.id).sort()).toEqual(
          [big.id, held.id].sort(),
        );
      });

      it("another tenant cannot see, change, attach or delete a tenant's media", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const m = mediaInput();
        await as(alice, async (r) => {
          await r.media.insert(m);
          await r.media.markReady(m.id);
        });
        const bobRec = await as(bob, (r) => insertRecord(r, { name: "Bob's" }));
        await as(bob, async (r) => {
          expect(await r.media.findById(m.id)).toBeNull();
          expect(await r.media.listAll()).toEqual([]);
          expect(await r.media.countCreatedSince(at(-1))).toBe(0);
          await r.media.detach(m.id, t0);
          await r.media.markDeleting([m.id]);
          await r.media.remove([m.id]);
        });
        expect(await as(bob, (r) => r.media.attach(m.id, bobRec.id, t0))).toBe(false);
        await expect(as(bob, (r) => r.media.markReady(m.id))).rejects.toBeInstanceOf(RecordNotFoundError);
        expect(await as(alice, (r) => r.media.findById(m.id))).toMatchObject({
          status: "ready",
          recordId: null,
        });
        // A tenant cannot attach its media to another tenant's record either.
        await expect(as(alice, (r) => r.media.attach(m.id, bobRec.id, t0))).rejects.toThrow();
        void rec;
      });

      it("rolls back with the transaction", async () => {
        const m = mediaInput();
        await expect(
          as(alice, async (r) => {
            await r.media.insert(m);
            throw new Boom("no");
          }),
        ).rejects.toThrow("no");
        expect(await as(alice, (r) => r.media.findById(m.id))).toBeNull();
      });
    });

    describe("limits", () => {
      it("clampLimit: integer in [1, max], default when missing / non-finite", () => {
        const l = REPO_LIMITS.search;
        expect(clampLimit(undefined, l)).toBe(20);
        expect(clampLimit(Number.NaN, l)).toBe(20);
        expect(clampLimit(Number.POSITIVE_INFINITY, l)).toBe(20);
        expect(clampLimit(0, l)).toBe(1);
        expect(clampLimit(7.9, l)).toBe(7);
        expect(clampLimit(51, l)).toBe(50);
        expect(REPO_LIMITS).toEqual({
          recordsList: { default: 50, max: 100 },
          activeRecords: { default: 5000, max: 5000 },
          search: { default: 20, max: 50 },
          revisionsForRecord: { default: 50, max: 500 },
          revisionsRecent: { default: 20, max: 200 },
          pendingList: { default: 50, max: 200 },
          inboundLinks: { default: 20, max: 100 },
        });
      });
    });

    describe("transactions", () => {
      it("forTenant returns the callback's value", async () => {
        expect(await as(alice, async () => 42)).toBe(42);
      });

      it("a throw inside forTenant rolls back every write in it and rethrows the same error", async () => {
        const kept = await as(alice, (r) => insertRecord(r, { name: "Kept" }));
        const boom = new Boom("boom");
        let rolledBackId: string | undefined;
        await expect(
          as(alice, async (r) => {
            const rec = await insertRecord(r, { name: "Ghost" });
            rolledBackId = rec.id;
            await r.records.update(kept.id, { data: { name: "Changed" } });
            await r.revisions.insert(revisionInput(rec));
            await r.pending.insert(pendingInput(rec.id));
            await r.viewConfigs.upsert("relationships", { x: 1 });
            await r.packSettings.upsert("relationships", { enabled: false });
            throw boom;
          }),
        ).rejects.toBe(boom);
        await as(alice, async (r) => {
          expect(await r.records.findById(rolledBackId as string)).toBeNull();
          expect((await r.records.findById(kept.id))?.data).toEqual({ name: "Kept" });
          expect(await r.revisions.listRecent()).toEqual([]);
          expect(await r.pending.countPending()).toBe(0);
          expect(await r.viewConfigs.get("relationships")).toBeNull();
          expect(await r.packSettings.get("relationships")).toBeNull();
          expect(await r.records.countsByPack()).toEqual({ relationships: 1 });
        });
      });

      it("a failed transaction does not affect a later successful one", async () => {
        await expect(as(alice, async () => Promise.reject(new Boom("first")))).rejects.toThrow("first");
        const rec = await as(alice, (r) => insertRecord(r, { name: "After" }));
        expect((await as(alice, (r) => r.records.findById(rec.id)))?.data).toEqual({ name: "After" });
      });
    });

    describe("covers (2026-12-11)", () => {
      const t0 = new Date("2026-04-01T10:00:00.000Z");
      const found = {
        lookupKey: "openlibrary|dish||",
        status: "found" as const,
        provider: "openlibrary",
        imageUrl: "https://covers.openlibrary.org/b/id/1-M.jpg",
        largeImageUrl: "https://covers.openlibrary.org/b/id/1-L.jpg",
        sourceUrl: "https://openlibrary.org/works/OL1W",
        attemptedAt: t0,
      };

      it("put inserts the record's one row, then replaces it; find and listFor read it", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const first = await as(alice, (r) => r.covers.put(rec.id, { ...found, status: "pending" }));
        expect(first).toMatchObject({ recordId: rec.id, userId: alice, status: "pending", createdAt: t0 });
        const later = new Date(t0.getTime() + 1000);
        const second = await as(alice, (r) => r.covers.put(rec.id, { ...found, attemptedAt: later }));
        expect(second.id).toBe(first.id);
        expect(second).toMatchObject({
          status: "found",
          imageUrl: found.imageUrl,
          attemptedAt: later,
          createdAt: t0,
        });
        expect((await as(alice, (r) => r.covers.find(rec.id)))?.status).toBe("found");
        expect(await as(alice, (r) => r.covers.listFor([rec.id, uuid()]))).toHaveLength(1);
        expect(await as(alice, (r) => r.covers.listFor([]))).toEqual([]);
        expect(await as(alice, (r) => r.covers.find("not-a-uuid"))).toBeNull();
      });

      it("another tenant cannot read or write a record's cover", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        await as(alice, (r) => r.covers.put(rec.id, found));
        await expect(as(bob, (r) => r.covers.put(rec.id, found))).rejects.toThrow();
        await expect(as(bob, (r) => r.covers.put(uuid(), found))).rejects.toThrow();
        expect(await as(bob, (r) => r.covers.find(rec.id))).toBeNull();
        expect(await as(bob, (r) => r.covers.listFor([rec.id]))).toEqual([]);
      });
    });

    describe("record links (2026-12-11)", () => {
      const t0 = new Date("2026-04-01T10:00:00.000Z");
      const t1 = new Date("2026-04-02T10:00:00.000Z");
      const rel = (toRecordId: string) => ({ path: "/related", toRecordId });

      it("findByIds returns this tenant's records once each, any status, skipping unknown and malformed ids", async () => {
        const a = await as(alice, (r) => insertRecord(r, { name: "A" }));
        const b = await as(alice, (r) => insertRecord(r, { name: "B" }));
        await as(alice, (r) => r.records.update(b.id, { status: "archived" }));
        const theirs = await as(bob, (r) => insertRecord(r, { name: "Theirs" }));
        const found = await as(alice, (r) =>
          r.records.findByIds([a.id, b.id, a.id, theirs.id, uuid(), "nope"]),
        );
        expect(found.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
        expect(found.find((x) => x.id === b.id)?.status).toBe("archived");
        expect(await as(alice, (r) => r.records.findByIds([]))).toEqual([]);
      });

      it("add is idempotent; listFrom and remove work per (path, target)", async () => {
        const [from, x, y] = await as(alice, async (r) => [
          await insertRecord(r, { name: "From" }),
          await insertRecord(r, { name: "X" }),
          await insertRecord(r, { name: "Y" }),
        ]);
        await as(alice, (r) => r.links.add(from.id, [rel(x.id), rel(y.id)], t0));
        await as(alice, (r) => r.links.add(from.id, [rel(x.id)], t1));
        const listed = await as(alice, (r) => r.links.listFrom(from.id));
        expect(listed.map((l) => l.toRecordId).sort()).toEqual([x.id, y.id].sort());
        expect(listed.find((l) => l.toRecordId === x.id)).toMatchObject({
          fromRecordId: from.id,
          path: "/related",
          createdAt: t0,
        });
        await as(alice, (r) => r.links.remove(from.id, [rel(x.id), rel(uuid())]));
        expect((await as(alice, (r) => r.links.listFrom(from.id))).map((l) => l.toRecordId)).toEqual([y.id]);
      });

      it("listTouching: links at either end of the given records, newest first, this tenant's only", async () => {
        const [a, b, c, d] = await as(alice, async (r) => [
          await insertRecord(r, { name: "A" }),
          await insertRecord(r, { name: "B" }),
          await insertRecord(r, { name: "C" }),
          await insertRecord(r, { name: "D" }),
        ]);
        await as(alice, async (r) => {
          await r.links.add(a.id, [rel(b.id)], t0);
          await r.links.add(c.id, [rel(a.id)], t1);
          await r.links.add(c.id, [rel(d.id)], t1);
        });
        const touching = await as(alice, (r) => r.links.listTouching([a.id, "nope"]));
        expect(touching.map((l) => [l.fromRecordId, l.toRecordId])).toEqual([
          [c.id, a.id],
          [a.id, b.id],
        ]);
        expect(await as(alice, (r) => r.links.listTouching([]))).toEqual([]);
        expect(await as(bob, (r) => r.links.listTouching([a.id]))).toEqual([]);
      });

      it("listInbound: active sources only, newest link first, limited with truncated", async () => {
        const [to, s1, s2, s3] = await as(alice, async (r) => [
          await insertRecord(r, { name: "To" }),
          await insertRecord(r, { name: "S1" }),
          await insertRecord(r, { name: "S2" }),
          await insertRecord(r, { name: "S3" }),
        ]);
        await as(alice, async (r) => {
          await r.links.add(s1.id, [rel(to.id)], t0);
          await r.links.add(s2.id, [rel(to.id)], t1);
          await r.links.add(s3.id, [rel(to.id)], t1);
          await r.records.update(s3.id, { status: "archived" });
        });
        const all = await as(alice, (r) => r.links.listInbound(to.id));
        expect(all.items.map((i) => i.record.id)).toEqual([s2.id, s1.id]);
        expect(all.items[0]).toMatchObject({ path: "/related", linkedAt: t1 });
        expect(all.items[0]?.record.data).toEqual({ name: "S2" });
        expect(all.truncated).toBe(false);
        const one = await as(alice, (r) => r.links.listInbound(to.id, 1));
        expect(one).toMatchObject({ truncated: true });
        expect(one.items).toHaveLength(1);
        expect(await as(alice, (r) => r.links.listInbound("nope"))).toEqual({ items: [], truncated: false });
      });

      it("search linkedTo keeps only records linking to that id", async () => {
        const [to, s1, other] = await as(alice, async (r) => [
          await insertRecord(r, { name: "To" }),
          await insertRecord(r, { name: "Linked" }),
          await insertRecord(r, { name: "Unlinked" }),
        ]);
        await as(alice, (r) => r.links.add(s1.id, [rel(to.id)], t0));
        const hits = await as(alice, (r) => r.records.search({ linkedTo: to.id }));
        expect(hits.map((h) => h.id)).toEqual([s1.id]);
        expect(hits.some((h) => h.id === other.id)).toBe(false);
        expect(await as(alice, (r) => r.records.search({ linkedTo: "nope" }))).toEqual([]);
      });

      it("a link cannot reach another tenant's record, and another tenant sees none of them", async () => {
        const mine = await as(alice, (r) => insertRecord(r, { name: "Mine" }));
        const target = await as(alice, (r) => insertRecord(r, { name: "Target" }));
        const theirs = await as(bob, (r) => insertRecord(r, { name: "Theirs" }));
        await expect(as(alice, (r) => r.links.add(mine.id, [rel(theirs.id)], t0))).rejects.toThrow(
          RecordNotFoundError,
        );
        await expect(as(alice, (r) => r.links.add(mine.id, [rel(uuid())], t0))).rejects.toThrow(
          RecordNotFoundError,
        );
        await expect(as(bob, (r) => r.links.add(theirs.id, [rel(mine.id)], t0))).rejects.toThrow(
          RecordNotFoundError,
        );
        await as(alice, (r) => r.links.add(mine.id, [rel(target.id)], t0));
        expect(await as(bob, (r) => r.links.listFrom(mine.id))).toEqual([]);
        expect((await as(bob, (r) => r.links.listInbound(target.id))).items).toEqual([]);
      });
    });

    describe("link previews (spec 08)", () => {
      const t0 = new Date("2026-04-01T10:00:00.000Z");
      const at = (ms: number) => new Date(t0.getTime() + ms);
      const URL_A = "https://www.example-recipes.test/pad-thai";
      const URL_B = "https://cooking.example.test/b";

      it("claim inserts a pending row; claim again keeps metadata and photo state, resets status", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const first = await as(alice, (r) => r.linkPreviews.claim(rec.id, URL_A, t0));
        expect(first).toMatchObject({
          userId: alice,
          recordId: rec.id,
          url: URL_A,
          status: "pending",
          failure: null,
          title: null,
          siteName: null,
          description: null,
          finalUrl: null,
          imageUrl: null,
          photoState: "none",
          imageMediaId: null,
          fetchedAt: null,
        });
        expect(first.attemptedAt.getTime()).toBe(t0.getTime());
        expect(first.createdAt.getTime()).toBe(t0.getTime());
        const updated = await as(alice, (r) =>
          r.linkPreviews.update(first.id, {
            status: "ready",
            title: "Pad Thai",
            siteName: "Example",
            description: "Noodles.",
            finalUrl: URL_A,
            imageUrl: "https://img.example.test/a.jpg",
            photoState: "had_photo",
            fetchedAt: at(10),
          }),
        );
        expect(updated).toMatchObject({ status: "ready", title: "Pad Thai", photoState: "had_photo" });
        expect(updated.fetchedAt?.getTime()).toBe(at(10).getTime());
        const again = await as(alice, (r) => r.linkPreviews.claim(rec.id, URL_A, at(5000)));
        expect(again.id).toBe(first.id);
        expect(again).toMatchObject({ status: "pending", title: "Pad Thai", photoState: "had_photo" });
        expect(again.attemptedAt.getTime()).toBe(at(5000).getTime());
        expect(again.createdAt.getTime()).toBe(t0.getTime());
        expect((await as(alice, (r) => r.linkPreviews.find(rec.id, URL_A)))?.id).toBe(first.id);
        expect(await as(alice, (r) => r.linkPreviews.find(rec.id, URL_B))).toBeNull();
      });

      it("rows are per tenant: another tenant's record cannot be claimed, rows are invisible", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const row = await as(alice, (r) => r.linkPreviews.claim(rec.id, URL_A, t0));
        await expect(as(bob, (r) => r.linkPreviews.claim(rec.id, URL_A, t0))).rejects.toThrow();
        await expect(as(bob, (r) => r.linkPreviews.claim(uuid(), URL_A, t0))).rejects.toThrow();
        expect(await as(bob, (r) => r.linkPreviews.find(rec.id, URL_A))).toBeNull();
        await expect(as(bob, (r) => r.linkPreviews.update(row.id, { title: "x" }))).rejects.toBeInstanceOf(
          RecordNotFoundError,
        );
        expect(await as(bob, (r) => r.linkPreviews.countAttemptsSince(new Date(0)))).toBe(0);
        expect(await as(bob, (r) => r.linkPreviews.pruneOtherUrls(rec.id, null, at(1e9)))).toBe(0);
        expect((await as(alice, (r) => r.linkPreviews.find(rec.id, URL_A)))?.title).toBeNull();
      });

      it("imageMediaId must be the tenant's own media; deleting the media clears it", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const row = await as(alice, (r) => r.linkPreviews.claim(rec.id, URL_A, t0));
        const mediaId = uuid();
        const keys = { s: `u/x/${mediaId}/s.webp`, m: `u/x/${mediaId}/m.webp`, l: `u/x/${mediaId}/l.webp` };
        const input = {
          id: mediaId,
          keys,
          contentType: "image/webp",
          bytes: 10,
          width: 1,
          height: 1,
          createdAt: t0,
        };
        await as(bob, (r) => r.media.insert(input));
        await expect(
          as(alice, (r) => r.linkPreviews.update(row.id, { imageMediaId: mediaId })),
        ).rejects.toThrow();
        const own = { ...input, id: uuid() };
        await as(alice, (r) => r.media.insert(own));
        await as(alice, (r) =>
          r.linkPreviews.update(row.id, { photoState: "applied", imageMediaId: own.id }),
        );
        expect((await as(alice, (r) => r.linkPreviews.find(rec.id, URL_A)))?.imageMediaId).toBe(own.id);
        await as(alice, (r) => r.media.remove([own.id]));
        expect(await as(alice, (r) => r.linkPreviews.find(rec.id, URL_A))).toMatchObject({
          photoState: "applied",
          imageMediaId: null,
        });
      });

      it("recordAttempt logs every fetch (one row re-claimed counts each time); old entries are dropped", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        await as(alice, async (r) => {
          await r.linkPreviews.lockForFetch();
          await r.linkPreviews.recordAttempt(at(0));
          await r.linkPreviews.claim(rec.id, URL_A, at(0));
          await r.linkPreviews.recordAttempt(at(1000));
          await r.linkPreviews.claim(rec.id, URL_A, at(1000));
          await r.linkPreviews.recordAttempt(at(2000));
        });
        // Pruning the preview row never hides the fetches it took.
        await as(alice, (r) => r.linkPreviews.pruneOtherUrls(rec.id, null, at(1e9)));
        expect(await as(alice, (r) => r.linkPreviews.countAttemptsSince(at(1000)))).toBe(2);
        expect(await as(alice, (r) => r.linkPreviews.countAttemptsSince(at(0)))).toBe(3);
        expect(await as(alice, (r) => r.linkPreviews.countAttemptsSince(at(2001)))).toBe(0);
        expect(await as(bob, (r) => r.linkPreviews.countAttemptsSince(at(0)))).toBe(0);
        // An hour later the old entries are gone.
        await as(alice, (r) => r.linkPreviews.recordAttempt(at(2000 + 60 * 60 * 1000 + 1)));
        expect(await as(alice, (r) => r.linkPreviews.countAttemptsSince(at(0)))).toBe(1);
      });

      it("pruneOtherUrls deletes only the record's other links attempted before the cut-off", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        const other = await as(alice, (r) => insertRecord(r, { name: "Other" }));
        await as(alice, async (r) => {
          await r.linkPreviews.claim(rec.id, URL_A, at(0));
          await r.linkPreviews.claim(rec.id, URL_B, at(0));
          await r.linkPreviews.claim(rec.id, "https://late.example.test/", at(9000));
          await r.linkPreviews.claim(other.id, URL_B, at(0));
        });
        expect(await as(alice, (r) => r.linkPreviews.pruneOtherUrls(rec.id, URL_A, at(5000)))).toBe(1);
        expect(await as(alice, (r) => r.linkPreviews.find(rec.id, URL_A))).not.toBeNull();
        expect(await as(alice, (r) => r.linkPreviews.find(rec.id, URL_B))).toBeNull();
        expect(
          await as(alice, (r) => r.linkPreviews.find(rec.id, "https://late.example.test/")),
        ).not.toBeNull();
        expect(await as(alice, (r) => r.linkPreviews.find(other.id, URL_B))).not.toBeNull();
        expect(await as(alice, (r) => r.linkPreviews.pruneOtherUrls(rec.id, null, at(10_000)))).toBe(2);
      });

      it("a rolled-back transaction leaves no link preview row", async () => {
        const rec = await as(alice, (r) => insertRecord(r, { name: "Dish" }));
        await expect(
          as(alice, async (r) => {
            await r.linkPreviews.claim(rec.id, URL_A, t0);
            throw new Boom("no");
          }),
        ).rejects.toThrow("no");
        expect(await as(alice, (r) => r.linkPreviews.find(rec.id, URL_A))).toBeNull();
      });
    });
  });
}
