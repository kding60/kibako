/**
 * Migration 0007 (spec 09 D2): the public demo's read-only marker on Better Auth sessions. The
 * session table stays owner-only (app_user gets nothing, see integrity.test.ts), the column defaults
 * to false for every existing and future session, and the partial index serves the demo's rate
 * limit and clean-up.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rowsOf, type TestDb, withTenant } from "../src/testing/index.ts";
import { sqlState } from "./helpers.ts";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe("session.read_only (0007)", () => {
  it("is a NOT NULL boolean defaulting to false", async () => {
    const cols = rowsOf<{ is_nullable: string; column_default: string; data_type: string }>(
      await t.ownerDb.execute(sql`
        select is_nullable, column_default, data_type from information_schema.columns
        where table_name = 'session' and column_name = 'read_only'`),
    );
    expect(cols).toEqual([{ is_nullable: "NO", column_default: "false", data_type: "boolean" }]);

    const userId = await t.seedUser("demo-user");
    await t.ownerDb.execute(sql`
      insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
      values ('s1', now() + interval '1 hour', 'tok-1', now(), now(), ${userId})`);
    const rows = rowsOf<{ read_only: boolean }>(
      await t.ownerDb.execute(sql`select read_only from "session" where id = 's1'`),
    );
    expect(rows).toEqual([{ read_only: false }]);
  });

  it("has the partial index for the demo's rate limit and clean-up", async () => {
    const idx = rowsOf<{ indexdef: string }>(
      await t.ownerDb.execute(
        sql`select indexdef from pg_indexes where indexname = 'session_read_only_ip_created_idx'`,
      ),
    );
    expect(idx[0]?.indexdef).toMatch(/\(ip_address, created_at\) WHERE read_only/);
  });

  it("stays out of app_user's reach", async () => {
    const userId = await t.seedUser("someone");
    const failure = await withTenant(t.db, userId, (tx) =>
      tx.execute(sql`select read_only from "session"`),
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(sqlState(failure)).toBe("42501");
  });
});
