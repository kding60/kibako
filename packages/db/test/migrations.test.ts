/**
 * Migrations applied by a NON-superuser owner with CREATEROLE — the Neon setup (neondb_owner).
 * On PostgreSQL >= 16 the creator of a role only gets ADMIN OPTION on it, which does not allow
 * `SET ROLE`; 0001_rls therefore grants app_user to the migrating role WITH SET (withTenant runs
 * `SET LOCAL ROLE app_user` in every environment).
 *
 * Limitation: PGlite's session user is always the superuser `postgres` (SET ROLE permission is
 * checked against the session user), so the "SET ROLE denied without the grant" premise cannot be
 * reproduced here; we assert the grant itself (SET TRUE, INHERIT FALSE) exists for the
 * migrating role, which is what Postgres >= 16 checks.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../src/migrate.ts";

let pg: PGlite;

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(`
    CREATE ROLE neon_owner LOGIN CREATEROLE NOSUPERUSER;
    GRANT CREATE ON DATABASE postgres TO neon_owner;
    GRANT CREATE, USAGE ON SCHEMA public TO neon_owner;
    SET ROLE neon_owner;`);
  await runMigrations({ pglite: pg });
});
afterAll(async () => {
  await pg.close();
});

describe("0001_rls run as a non-superuser CREATEROLE owner", () => {
  it("the owner can SET LOCAL ROLE app_user and is then subject to RLS", async () => {
    const r = await pg.transaction(async (tx) => {
      await tx.query("set local role app_user");
      const who = await tx.query<{ cu: string }>("select current_user::text as cu");
      const n = await tx.query<{ n: number }>("select count(*)::int as n from records");
      return { cu: who.rows[0]?.cu, n: n.rows[0]?.n };
    });
    expect(r).toEqual({ cu: "app_user", n: 0 });
  });

  it("does not let the owner inherit app_user privileges (INHERIT FALSE) and is idempotent", async () => {
    const m = await pg.query<{ inherit_option: boolean; set_option: boolean }>(`
      select m.inherit_option, m.set_option from pg_auth_members m
      where m.roleid = 'app_user'::regrole and m.member = 'neon_owner'::regrole and m.set_option`);
    expect(m.rows).toEqual([{ inherit_option: false, set_option: true }]);
    await expect(runMigrations({ pglite: pg })).resolves.toBeUndefined();
  });
});
