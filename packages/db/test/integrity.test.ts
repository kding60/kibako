/**
 * Audit-trail integrity (C1), cross-tenant FK side channels (C2) and the privilege catalog (C4):
 * app_user can touch exactly the seven RLS-protected app tables and nothing of Better Auth.
 */

import { is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authSchema } from "../src/index.ts";
import { APP_TABLE_NAMES } from "../src/schema/app.ts";
import { createTestDb, rowsOf, type TestDb, withTenant } from "../src/testing/index.ts";
import { insertRecord, sqlState } from "./helpers.ts";

let t: TestDb;
let a: string;
let b: string;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  a = await t.seedUser("user-a");
  b = await t.seedUser("user-b");
});

const revision = (recordId: string, revertsRevisionId: string | null = null) => ({
  recordId,
  packType: "recipes",
  operation: revertsRevisionId ? ("revert" as const) : ("create" as const),
  schemaVersion: 1,
  previousData: null,
  newData: { title: "x" },
  previousStatus: null,
  newStatus: "active" as const,
  actor: "agent" as const,
  actorDetail: "test",
  revertsRevisionId,
});

/** Seeds one record + create revision + revert revision + pending + view config + setting. */
async function seedTenant(userId: string) {
  return t.uow.forTenant(userId, async (repos) => {
    const rec = await insertRecord(repos, "recipes", { title: `${userId} soup` });
    const rev = await repos.revisions.insert(revision(rec.id));
    const revert = await repos.revisions.insert(revision(rec.id, rev.id));
    await repos.pending.insert({
      packType: "recipes",
      recordId: rec.id,
      operation: "update",
      payload: { title: "y" },
      schemaVersion: 1,
      reason: "non_additive_update",
      actorDetail: "test",
    });
    await repos.viewConfigs.upsert("recipes", { collection: { default_layout: "table" } });
    await repos.packSettings.upsert("recipes", { captureMode: "explicit" });
    await repos.userSettings.update({ allowChatApprovals: true });
    const mediaId = crypto.randomUUID();
    await repos.media.insert({
      id: mediaId,
      keys: { s: "k/s", m: "k/m", l: "k/l" },
      contentType: "image/webp",
      bytes: 10,
      width: 1,
      height: 1,
      createdAt: new Date(),
    });
    await repos.media.markReady(mediaId);
    await repos.media.attach(mediaId, rec.id, new Date());
    const preview = await repos.linkPreviews.claim(rec.id, "https://example.test/soup", new Date());
    await repos.linkPreviews.update(preview.id, { photoState: "applied", imageMediaId: mediaId });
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
    const friend = await insertRecord(repos, "relationships", { name: `${userId} friend` });
    await repos.links.add(rec.id, [{ path: "/related", toRecordId: friend.id }], new Date());
    return { recordId: rec.id, revisionId: rev.id, revertId: revert.id, mediaId, previewId: preview.id };
  });
}

async function ownerCounts(userId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of APP_TABLE_NAMES) {
    const r = await t.ownerDb.execute(
      sql`select count(*)::int as n from ${sql.identifier(table)} where user_id = ${userId}`,
    );
    out[table] = rowsOf<{ n: number }>(r)[0]?.n ?? -1;
  }
  return out;
}

const fail = (p: Promise<unknown>) => p.then(() => undefined).catch((e: unknown) => e);

describe("C1: the audit trail cannot be deleted out from under a record", () => {
  it("app_user has no DELETE on records, record_revisions, pending_changes, user_pack_settings or user_settings (42501)", async () => {
    const { recordId } = await seedTenant(a);
    for (const table of [
      "records",
      "record_revisions",
      "pending_changes",
      "user_pack_settings",
      "user_settings",
    ]) {
      const err = await fail(
        withTenant(t.db, a, (tx) =>
          tx.execute(sql`delete from ${sql.identifier(table)} where user_id = ${a}`),
        ),
      );
      expect(sqlState(err), table).toBe("42501");
    }
    expect((await ownerCounts(a)).records).toBe(2);
    expect(rowsOf(await t.ownerDb.execute(sql`select 1 from records where id = ${recordId}`))).toHaveLength(
      1,
    );
  });

  it("even the owner cannot delete a record that has revisions (FK NO ACTION, 23503)", async () => {
    const { recordId } = await seedTenant(a);
    const err = await fail(t.ownerDb.execute(sql`delete from records where id = ${recordId}`));
    expect(sqlState(err)).toBe("23503");
  });

  it("deleting a user (as owner) cascades their records, revisions, pending, configs and settings cleanly", async () => {
    await seedTenant(a);
    await seedTenant(b);
    expect(await ownerCounts(a)).toEqual({
      records: 2,
      record_revisions: 2,
      pending_changes: 1,
      user_view_configs: 1,
      user_pack_settings: 1,
      user_settings: 1,
      media: 1,
      link_previews: 1,
      link_fetch_attempts: 1,
      record_covers: 1,
      record_links: 1,
    });
    await t.ownerDb.execute(sql`delete from "user" where id = ${a}`);
    expect(Object.values(await ownerCounts(a))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await ownerCounts(b)).toEqual({
      records: 2,
      record_revisions: 2,
      pending_changes: 1,
      user_view_configs: 1,
      user_pack_settings: 1,
      user_settings: 1,
      media: 1,
      link_previews: 1,
      link_fetch_attempts: 1,
      record_covers: 1,
      record_links: 1,
    });
  });
});

describe("C2: no cross-tenant existence oracle through foreign keys", () => {
  it("attaching media to another tenant's record fails exactly like a random record id (23503)", async () => {
    const theirs = await seedTenant(b);
    const mine = await seedTenant(a);
    const attach = (recordId: string) =>
      fail(t.uow.forTenant(a, (r) => r.media.attach(mine.mediaId, recordId, new Date())));
    // mine.mediaId is already attached to my record: insert a fresh one to test the FK.
    const fresh = crypto.randomUUID();
    await t.uow.forTenant(a, async (r) => {
      await r.media.insert({
        id: fresh,
        keys: { s: "s", m: "m", l: "l" },
        contentType: "image/webp",
        bytes: 1,
        width: 1,
        height: 1,
        createdAt: new Date(),
      });
      await r.media.markReady(fresh);
    });
    const attachFresh = (recordId: string) =>
      fail(t.uow.forTenant(a, (r) => r.media.attach(fresh, recordId, new Date())));
    expect(sqlState(await attachFresh(theirs.recordId))).toBe("23503");
    expect(sqlState(await attachFresh(crypto.randomUUID()))).toBe("23503");
    void attach;
  });

  it("a link preview for another tenant's record or media fails exactly like a random id (23503)", async () => {
    const theirs = await seedTenant(b);
    const mine = await seedTenant(a);
    const claim = (recordId: string) =>
      fail(t.uow.forTenant(a, (r) => r.linkPreviews.claim(recordId, "https://x.test/", new Date())));
    expect(sqlState(await claim(theirs.recordId))).toBe("23503");
    expect(sqlState(await claim(crypto.randomUUID()))).toBe("23503");
    const setImage = (mediaId: string) =>
      fail(t.uow.forTenant(a, (r) => r.linkPreviews.update(mine.previewId, { imageMediaId: mediaId })));
    expect(sqlState(await setImage(theirs.mediaId))).toBe("23503");
    expect(sqlState(await setImage(crypto.randomUUID()))).toBe("23503");
  });

  it("deleting the media row (GC) clears image_media_id and keeps the preview row", async () => {
    const mine = await seedTenant(a);
    await t.uow.forTenant(a, async (r) => {
      await r.media.detach(mine.mediaId, new Date());
      await r.media.markDeleting([mine.mediaId]);
      await r.media.remove([mine.mediaId]);
    });
    const row = await t.uow.forTenant(a, (r) =>
      r.linkPreviews.find(mine.recordId, "https://example.test/soup"),
    );
    expect(row).toMatchObject({ id: mine.previewId, imageMediaId: null, photoState: "applied" });
  });

  it("record_revisions.actor accepts 'system' (0006) and nothing else new", async () => {
    const mine = await seedTenant(a);
    await t.uow.forTenant(a, (r) => r.revisions.insert({ ...revision(mine.recordId), actor: "system" }));
    const bad = await fail(
      t.uow.forTenant(a, (r) =>
        r.revisions.insert({ ...revision(mine.recordId), actor: "robot" as unknown as "system" }),
      ),
    );
    expect(sqlState(bad)).toBe("23514");
  });

  it("a revision for another tenant's record fails exactly like one for a random id (23503)", async () => {
    const theirs = await seedTenant(b);
    const mine = await seedTenant(a);
    const insert = (recordId: string, reverts: string | null = null) =>
      fail(t.uow.forTenant(a, (r) => r.revisions.insert(revision(recordId, reverts))));
    const foreign = await insert(theirs.recordId);
    const random = await insert(crypto.randomUUID());
    expect(sqlState(foreign)).toBe("23503");
    expect(sqlState(random)).toBe("23503");
    // reverts_revision_id: another tenant's revision vs a random one, on my own record
    const foreignRev = await insert(mine.recordId, theirs.revisionId);
    const randomRev = await insert(mine.recordId, crypto.randomUUID());
    expect(sqlState(foreignRev)).toBe("23503");
    expect(sqlState(randomRev)).toBe("23503");
    // the positive case still works
    await expect(
      t.uow.forTenant(a, (r) => r.revisions.insert(revision(mine.recordId, mine.revisionId))),
    ).resolves.toMatchObject({ revertsRevisionId: mine.revisionId });
    // nothing of B changed
    expect((await ownerCounts(b)).record_revisions).toBe(2);
  });
});

describe("C4: app_user privileges (auth tables are off-limits)", () => {
  const authTables = Object.values(authSchema)
    .filter((v) => is(v, PgTable))
    .map((table) => getTableConfig(table as PgTable).name)
    .sort();

  it("knows the Better Auth tables", () => {
    expect(authTables).toEqual(
      expect.arrayContaining(["account", "jwks", "oauth_access_token", "session", "user", "verification"]),
    );
  });

  it("every table in public that app_user has ANY privilege on is an app table with RLS enabled + forced", async () => {
    const rows = rowsOf<{ relname: string; rls: boolean; force: boolean }>(
      await t.ownerDb.execute(sql`
        select c.relname::text as relname, c.relrowsecurity as rls, c.relforcerowsecurity as force
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
           and (has_table_privilege('app_user', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                or has_any_column_privilege('app_user', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))
         order by 1`),
    );
    expect(rows.map((r) => r.relname)).toEqual([...APP_TABLE_NAMES].sort());
    for (const r of rows) expect(r, r.relname).toMatchObject({ rls: true, force: true });
  });

  it("app_user has no privilege at all on any auth table, any sequence, and no default privileges", async () => {
    const authPrivs = rowsOf<{ relname: string }>(
      await t.ownerDb.execute(sql`
        select c.relname::text as relname from pg_class c
         where c.relname in (${sql.join(
           authTables.map((n) => sql`${n}`),
           sql`, `,
         )}) and c.relnamespace = 'public'::regnamespace
           and (has_table_privilege('app_user', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                or has_any_column_privilege('app_user', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))`),
    );
    expect(authPrivs).toEqual([]);
    const seqPrivs = rowsOf(
      await t.ownerDb.execute(sql`
        select c.relname from pg_class c
         where c.relkind = 'S' and c.relnamespace = 'public'::regnamespace
           and case when c.relkind = 'S' then has_sequence_privilege('app_user', c.oid, 'USAGE, SELECT, UPDATE') end`),
    );
    expect(seqPrivs).toEqual([]);
    const defaults = rowsOf(
      await t.ownerDb.execute(sql`
        select 1 from pg_default_acl d, aclexplode(d.defaclacl) x
         where x.grantee = (select oid from pg_roles where rolname = 'app_user')`),
    );
    expect(defaults).toEqual([]);
  });

  it("grants exactly the documented operations per app table", async () => {
    const rows = rowsOf<{ table_name: string; privs: string }>(
      await t.ownerDb.execute(sql`
        select table_name::text, string_agg(privilege_type::text, ',' order by privilege_type) as privs
          from information_schema.role_table_grants
         where grantee = 'app_user' and table_schema = 'public'
         group by table_name order by table_name`),
    );
    expect(Object.fromEntries(rows.map((r) => [r.table_name, r.privs]))).toEqual({
      link_fetch_attempts: "DELETE,INSERT,SELECT",
      link_previews: "DELETE,INSERT,SELECT,UPDATE",
      media: "DELETE,INSERT,SELECT,UPDATE",
      pending_changes: "INSERT,SELECT,UPDATE",
      record_revisions: "INSERT,SELECT",
      record_covers: "INSERT,SELECT,UPDATE",
      record_links: "DELETE,INSERT,SELECT",
      records: "INSERT,SELECT,UPDATE",
      user_pack_settings: "INSERT,SELECT,UPDATE",
      user_settings: "INSERT,SELECT,UPDATE",
      user_view_configs: "DELETE,INSERT,SELECT,UPDATE",
    });
  });

  it.each(["session", "jwks", "user", "account", "verification", "oauth_access_token", "passkey"])(
    "inside withTenant, select from %s fails with 42501",
    async (table) => {
      const err = await fail(
        withTenant(t.db, a, (tx) => tx.execute(sql`select * from ${sql.identifier(table)}`)),
      );
      expect(sqlState(err)).toBe("42501");
    },
  );

  it("a table created later is NOT auto-granted to app_user", async () => {
    await t.ownerDb.execute(sql`create table zz_future_auth_table (id text primary key)`);
    try {
      const err = await fail(
        withTenant(t.db, a, (tx) => tx.execute(sql`select * from zz_future_auth_table`)),
      );
      expect(sqlState(err)).toBe("42501");
    } finally {
      await t.ownerDb.execute(sql`drop table zz_future_auth_table`);
    }
  });
});
