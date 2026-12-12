/**
 * Tenant isolation (spec 02 §2/§6, ADR-3): RLS with FORCE on every app table, exercised as
 * app_user via withTenant — including raw SQL inside tenant A's transaction that tries to touch
 * tenant B's rows (i.e. without the repositories' defense-in-depth userId filter).
 */
import { type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { APP_TABLE_NAMES } from "../src/schema/app.ts";
import { createTestDb, rowsOf, type TestDb, withTenant } from "../src/testing/index.ts";
import { insertRecord, sqlState } from "./helpers.ts";

const TABLES = [
  "records",
  "record_revisions",
  "pending_changes",
  "user_view_configs",
  "user_pack_settings",
  "user_settings",
  "media",
  "link_previews",
  "link_fetch_attempts",
  "record_covers",
  "record_links",
] as const;
type Table = (typeof TABLES)[number];

it("covers every app table (a new tenant table must be added to TABLES)", () => {
  expect([...TABLES].sort()).toEqual([...APP_TABLE_NAMES].sort());
});

/** A harmless column to SET for the cross-tenant UPDATE attempt. */
const UPDATE_SET: Record<
  Exclude<Table, "record_revisions" | "link_fetch_attempts" | "record_links">,
  string
> = {
  records: "search_text = 'hacked'",
  pending_changes: "reason = 'hacked'",
  user_view_configs: `view_override = '{"hacked":true}'`,
  user_pack_settings: "enabled = false",
  user_settings: "allow_chat_approvals = true",
  media: "status = 'deleting'",
  link_previews: "title = 'hacked'",
  record_covers: "image_url = 'https://evil.test/x.jpg'",
};

let t: TestDb;
let a: string;
let b: string;
let bRecordId: string;
let aRecordId: string;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

async function seedTenant(userId: string): Promise<string> {
  return t.uow.forTenant(userId, async (repos) => {
    const rec = await insertRecord(repos, "recipes", { title: `${userId} soup` });
    await repos.revisions.insert({
      recordId: rec.id,
      packType: "recipes",
      operation: "create",
      schemaVersion: 1,
      previousData: null,
      newData: rec.data,
      previousStatus: null,
      newStatus: "active",
      actor: "agent",
      actorDetail: "test",
      revertsRevisionId: null,
    });
    await repos.pending.insert({
      packType: "recipes",
      recordId: rec.id,
      operation: "update",
      payload: { title: "x" },
      schemaVersion: 1,
      reason: "capture_mode_suggest",
      actorDetail: "test",
    });
    await repos.viewConfigs.upsert("recipes", { layout: "cards" });
    await repos.packSettings.upsert("recipes", { captureMode: "suggest" });
    await repos.userSettings.update({ allowChatApprovals: false });
    const mediaId = crypto.randomUUID();
    await repos.media.insert({
      id: mediaId,
      keys: { s: `u/${userId}/s`, m: `u/${userId}/m`, l: `u/${userId}/l` },
      contentType: "image/webp",
      bytes: 100,
      width: 10,
      height: 10,
      createdAt: new Date(),
    });
    await repos.media.markReady(mediaId);
    await repos.media.attach(mediaId, rec.id, new Date());
    await repos.linkPreviews.claim(rec.id, "https://example.test/soup", new Date());
    await repos.linkPreviews.recordAttempt(new Date());
    await repos.covers.put(rec.id, {
      lookupKey: "k",
      status: "found",
      provider: "openlibrary",
      imageUrl: "https://covers.openlibrary.org/b/id/1-M.jpg",
      largeImageUrl: null,
      sourceUrl: "https://openlibrary.org/works/OL1W",
      attemptedAt: new Date(),
    });
    // A second record (archived, so the active-record assertions below still see one) for one link.
    const friend = await insertRecord(repos, "relationships", { name: `${userId} friend` });
    await repos.records.update(friend.id, { status: "archived" });
    await repos.links.add(rec.id, [{ path: "/related", toRecordId: friend.id }], new Date());
    return rec.id;
  });
}

/** Rows seedTenant leaves per tenant (1 unless listed). */
const SEEDED: Partial<Record<Table, number>> = { records: 2 };
const seeded = (table: Table) => SEEDED[table] ?? 1;

/** Owner (RLS-bypassing) count of a tenant's rows in a table. */
async function ownerCount(table: Table, userId: string): Promise<number> {
  const r = await t.ownerDb.execute(
    sql`select count(*)::int as n from ${sql.identifier(table)} where user_id = ${userId}`,
  );
  return rowsOf<{ n: number }>(r)[0]?.n ?? -1;
}

function foreignInsert(table: Table, userId: string): SQL {
  switch (table) {
    case "records":
      return sql`insert into records (user_id, pack_type, data) values (${userId}, 'recipes', '{}')`;
    case "record_revisions":
      return sql`insert into record_revisions (record_id, user_id, pack_type, operation, schema_version, new_status, actor)
                 values (${aRecordId}, ${userId}, 'recipes', 'create', 1, 'active', 'agent')`;
    case "pending_changes":
      return sql`insert into pending_changes (user_id, pack_type, record_id, operation, schema_version, reason)
                 values (${userId}, 'recipes', gen_random_uuid(), 'create', 1, 'capture_mode_suggest')`;
    case "user_view_configs":
      return sql`insert into user_view_configs (user_id, pack_type, view_override) values (${userId}, 'other', '{}')`;
    case "user_pack_settings":
      return sql`insert into user_pack_settings (user_id, pack_type) values (${userId}, 'other')`;
    case "user_settings":
      // B already has a row (PK = user_id): RLS WITH CHECK rejects before the PK would.
      return sql`insert into user_settings (user_id) values (${userId})`;
    case "media":
      return sql`insert into media (user_id, key_small, key_medium, key_large, content_type, bytes, width, height, created_at)
                 values (${userId}, 'a', 'b', 'c', 'image/webp', 1, 1, 1, now())`;
    case "link_previews":
      return sql`insert into link_previews (user_id, record_id, url, status, attempted_at, created_at)
                 values (${userId}, ${bRecordId}, 'https://other.test/', 'pending', now(), now())`;
    case "link_fetch_attempts":
      return sql`insert into link_fetch_attempts (user_id, attempted_at) values (${userId}, now())`;
    case "record_covers":
      return sql`insert into record_covers (user_id, record_id, lookup_key, status, attempted_at, created_at)
                 values (${userId}, ${bRecordId}, 'k', 'pending', now(), now())`;
    case "record_links":
      return sql`insert into record_links (user_id, from_record_id, to_record_id, path, created_at)
                 values (${userId}, ${bRecordId}, ${aRecordId}, '/related', now())`;
  }
}

beforeEach(async () => {
  await t.reset();
  a = await t.seedUser("user-a");
  b = await t.seedUser("user-b");
  aRecordId = await seedTenant(a);
  bRecordId = await seedTenant(b);
});

describe.each(TABLES)("RLS on %s", (table) => {
  it("raw SELECT inside tenant A's transaction returns only A's rows", async () => {
    const owners = await withTenant(t.db, a, async (tx) =>
      rowsOf<{ user_id: string }>(await tx.execute(sql`select user_id from ${sql.identifier(table)}`)),
    );
    expect(owners.map((r) => r.user_id)).toEqual(Array(seeded(table)).fill(a));
    // ...even when explicitly asking for B's rows
    const forB = await withTenant(t.db, a, async (tx) =>
      rowsOf(await tx.execute(sql`select 1 from ${sql.identifier(table)} where user_id = ${b}`)),
    );
    expect(forB).toEqual([]);
  });

  it("returns zero rows when no tenant is set", async () => {
    const rows = await t.db.transaction(async (tx) => {
      await tx.execute(sql`set local role app_user`);
      return rowsOf(await tx.execute(sql`select 1 from ${sql.identifier(table)}`));
    });
    expect(rows).toEqual([]);
  });

  it("rejects inserting a row with another tenant's user_id", async () => {
    const err = await withTenant(t.db, a, (tx) => tx.execute(foreignInsert(table, b))).catch(
      (e: unknown) => e,
    );
    expect(sqlState(err)).toBe("42501");
    expect(await ownerCount(table, b)).toBe(seeded(table));
  });

  it("rejects inserts when no tenant is set", async () => {
    const err = await t.db
      .transaction(async (tx) => {
        await tx.execute(sql`set local role app_user`);
        await tx.execute(foreignInsert(table, a));
      })
      .catch((e: unknown) => e);
    expect(sqlState(err)).toBe("42501");
  });

  if (table === "link_fetch_attempts") {
    it("raw DELETE (append-and-prune log, no UPDATE) of B's rows inside A's transaction affects 0 rows", async () => {
      const del = await withTenant(t.db, a, async (tx) =>
        rowsOf(await tx.execute(sql`delete from link_fetch_attempts where user_id = ${b} returning 1`)),
      );
      expect(del).toHaveLength(0);
      expect(await ownerCount(table, b)).toBe(seeded(table));
    });
  }

  if (table === "record_links") {
    it("raw DELETE (add-and-remove index, no UPDATE) of B's rows inside A's transaction affects 0 rows", async () => {
      const del = await withTenant(t.db, a, async (tx) =>
        rowsOf(await tx.execute(sql`delete from record_links where user_id = ${b} returning 1`)),
      );
      expect(del).toHaveLength(0);
      expect(await ownerCount(table, b)).toBe(1);
      const err = await withTenant(t.db, a, (tx) =>
        tx.execute(sql`update record_links set path = '/x' where user_id = ${a}`),
      ).catch((e: unknown) => e);
      expect(sqlState(err)).toBe("42501");
    });
  }

  if (table !== "record_revisions" && table !== "link_fetch_attempts" && table !== "record_links") {
    it("raw UPDATE (and DELETE where granted) of B's rows inside A's transaction affect 0 rows", async () => {
      const affected = await withTenant(t.db, a, async (tx) => {
        const upd = rowsOf(
          await tx.execute(
            sql`update ${sql.identifier(table)} set ${sql.raw(UPDATE_SET[table])} where user_id = ${b} returning 1`,
          ),
        );
        // DELETE is granted on user_view_configs, media, link_previews and link_fetch_attempts only
        const del =
          table === "user_view_configs" || table === "media" || table === "link_previews"
            ? rowsOf(
                await tx.execute(sql`delete from ${sql.identifier(table)} where user_id = ${b} returning 1`),
              )
            : [];
        // an unqualified UPDATE/DELETE also cannot reach B's rows
        const updAll = rowsOf(
          await tx.execute(
            sql`update ${sql.identifier(table)} set ${sql.raw(UPDATE_SET[table])} returning user_id`,
          ),
        );
        return { upd: upd.length, del: del.length, updAll: updAll as Array<{ user_id: string }> };
      });
      expect(affected.upd).toBe(0);
      expect(affected.del).toBe(0);
      expect(affected.updAll.every((r) => r.user_id === a)).toBe(true);
      expect(await ownerCount(table, b)).toBe(seeded(table));
    });

    it("cannot move an own row to another tenant (WITH CHECK on UPDATE)", async () => {
      const err = await withTenant(t.db, a, (tx) =>
        tx.execute(sql`update ${sql.identifier(table)} set user_id = ${b} where user_id = ${a}`),
      ).catch((e: unknown) => e);
      expect(sqlState(err)).toBe("42501");
    });
  }
});

describe("record_revisions is append-only for app_user", () => {
  it("denies UPDATE even of own revisions", async () => {
    const err = await withTenant(t.db, a, (tx) =>
      tx.execute(sql`update record_revisions set actor_detail = 'tampered' where user_id = ${a}`),
    ).catch((e: unknown) => e);
    expect(sqlState(err)).toBe("42501");
  });

  it("denies DELETE even of own revisions", async () => {
    const err = await withTenant(t.db, a, (tx) =>
      tx.execute(sql`delete from record_revisions where user_id = ${a}`),
    ).catch((e: unknown) => e);
    expect(sqlState(err)).toBe("42501");
    expect(await ownerCount("record_revisions", a)).toBe(1);
  });

  it("denies UPDATE/DELETE of another tenant's revisions", async () => {
    for (const stmt of [
      sql`update record_revisions set actor_detail = 'x' where user_id = ${b}`,
      sql`delete from record_revisions where user_id = ${b}`,
    ]) {
      const err = await withTenant(t.db, a, (tx) => tx.execute(stmt)).catch((e: unknown) => e);
      expect(sqlState(err)).toBe("42501");
    }
    expect(await ownerCount("record_revisions", b)).toBe(1);
  });
});

describe("repositories cannot reach another tenant's rows", () => {
  it("returns null / empty / not-found for B's ids from A's unit of work", async () => {
    const bIds = await t.uow.forTenant(b, async (repos) => ({
      revision: (await repos.revisions.listForRecord(bRecordId))[0]?.id ?? "",
      pending: (await repos.pending.listPendingForRecord(bRecordId))[0]?.id ?? "",
      media: (await repos.media.listAll())[0]?.id ?? "",
    }));
    await t.uow.forTenant(a, async (repos) => {
      expect(await repos.records.findById(bRecordId)).toBeNull();
      await expect(repos.records.update(bRecordId, { status: "archived" })).rejects.toThrow(/not found/);
      expect(await repos.revisions.findById(bIds.revision)).toBeNull();
      expect(await repos.revisions.listForRecord(bRecordId)).toEqual([]);
      expect(await repos.pending.findById(bIds.pending)).toBeNull();
      expect(await repos.pending.listPendingForRecord(bRecordId)).toEqual([]);
      await expect(repos.pending.resolve(bIds.pending, "approved")).rejects.toThrow(/not found/);
      expect(await repos.records.search({ text: "soup" })).toHaveLength(1);
      expect(await repos.records.countsByPack()).toEqual({ recipes: 1 });
      const all = await repos.records.listActive({ packType: "recipes" });
      expect(all.items.map((r) => r.id)).toEqual([aRecordId]);
      expect(all.truncated).toBe(false);
      expect(await repos.pending.countPending()).toBe(1);
      // Media: another tenant's id is simply not found (the /media route answers 404, not 403).
      expect(await repos.media.findById(bIds.media)).toBeNull();
      await expect(repos.media.markReady(bIds.media)).rejects.toThrow(/not found/);
      await repos.media.remove([bIds.media]);
      expect((await repos.media.usage()).usedCount).toBe(1);
      // Link previews (spec 08): B's rows are invisible and cannot be claimed through B's record.
      expect(await repos.linkPreviews.find(bRecordId, "https://example.test/soup")).toBeNull();
      expect(await repos.covers.find(bRecordId)).toBeNull();
      expect(await repos.covers.listFor([bRecordId])).toEqual([]);
      expect(await repos.linkPreviews.countAttemptsSince(new Date(0))).toBe(1);
      expect(await repos.linkPreviews.pruneOtherUrls(bRecordId, null, new Date(Date.now() + 1e9))).toBe(0);
    });
    expect(
      await t.uow.forTenant(b, (repos) => repos.linkPreviews.find(bRecordId, "https://example.test/soup")),
    ).not.toBeNull();
    expect(await t.uow.forTenant(b, (repos) => repos.media.findById(bIds.media))).not.toBeNull();
    expect(
      rowsOf<{ status: string }>(
        await t.ownerDb.execute(sql`select status from records where id = ${bRecordId}`),
      )[0]?.status,
    ).toBe("active");
  });
});
