import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { APP_TABLE_NAMES } from "../src/schema/app.ts";
import { createTestDb, rowsOf, type TestDb, withTenant } from "../src/testing/index.ts";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

describe("test harness", () => {
  it("runs tenant transactions as app_user (NOSUPERUSER NOBYPASSRLS), not the superuser owner", async () => {
    const userId = await t.seedUser();
    const who = await withTenant(t.db, userId, async (tx) => {
      const r = await tx.execute(sql`
        select current_user::text as current_user, r.rolsuper, r.rolbypassrls,
               current_setting('app.current_user_id', true) as tenant
        from pg_roles r where r.rolname = current_user`);
      return rowsOf<Record<string, unknown>>(r)[0];
    });
    expect(who).toEqual({ current_user: "app_user", rolsuper: false, rolbypassrls: false, tenant: userId });
  });

  it("resets role and tenant after the transaction", async () => {
    const userId = await t.seedUser();
    await withTenant(t.db, userId, async () => undefined);
    const r = rowsOf<{ cu: string; tenant: string | null }>(
      await t.db.execute(
        sql`select current_user::text as cu, current_setting('app.current_user_id', true) as tenant`,
      ),
    );
    expect(r[0]?.cu).toBe("postgres");
    expect(r[0]?.tenant ?? "").toBe("");
  });

  it("enables + forces RLS with a tenant_isolation policy on every app table", async () => {
    const r = rowsOf<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
      policies: number;
    }>(
      await t.ownerDb.execute(sql`
        select c.relname, c.relrowsecurity, c.relforcerowsecurity,
               (select count(*)::int from pg_policies p where p.tablename = c.relname and p.policyname = 'tenant_isolation') as policies
        from pg_class c
        where c.relkind = 'r' and c.relname in (${sql.join(
          APP_TABLE_NAMES.map((n) => sql`${n}`),
          sql`, `,
        )})
        order by c.relname`),
    );
    expect(r).toHaveLength(APP_TABLE_NAMES.length);
    for (const row of r) {
      expect(row).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true, policies: 1 });
    }
  });

  it("does not create the vector extension or an embedding column (ADR-12)", async () => {
    const ext = rowsOf(await t.ownerDb.execute(sql`select 1 from pg_extension where extname = 'vector'`));
    const col = rowsOf(
      await t.ownerDb.execute(
        sql`select 1 from information_schema.columns where table_name = 'records' and column_name = 'embedding'`,
      ),
    );
    expect(ext).toHaveLength(0);
    expect(col).toHaveLength(0);
  });

  it("rejects invalid tenant ids before opening a transaction", async () => {
    for (const bad of ["", "  ", " padded", "x".repeat(256), "a\u0000b"]) {
      await expect(withTenant(t.db, bad, async () => 1)).rejects.toThrow(TypeError);
    }
  });
});
