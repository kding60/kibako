/**
 * C3: app_user hardening runs on EVERY runMigrations, and assertRuntimeRoleSafe rejects any login
 * role that could bypass RLS. PGlite's session is always the superuser; `SET SESSION AUTHORIZATION`
 * (allowed for a superuser session) makes session_user = current_user = app_user, i.e. what a real
 * app_user login looks like. Own PGlite instance: this file changes role attributes.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertRuntimeRoleSafe, UnsafeRuntimeRoleError } from "../src/index.ts";
import { runMigrations } from "../src/migrate.ts";
import { createPgliteDb } from "../src/testing/index.ts";

let pg: PGlite;

beforeAll(async () => {
  pg = await PGlite.create();
  await runMigrations({ pglite: pg });
});
afterAll(async () => {
  await pg.close();
});

async function asAppUserLogin<T>(fn: () => Promise<T>): Promise<T> {
  await pg.exec("SET SESSION AUTHORIZATION app_user");
  try {
    return await fn();
  } finally {
    // (RESET SESSION AUTHORIZATION is a no-op on PGlite; the authenticated user is still postgres)
    await pg.exec("SET SESSION AUTHORIZATION postgres");
  }
}

const check = () => assertRuntimeRoleSafe(createPgliteDb(pg));

describe("assertRuntimeRoleSafe", () => {
  it("passes for an app_user login", async () => {
    await expect(asAppUserLogin(check)).resolves.toBeUndefined();
  });

  it("fails for the owner (superuser) connection", async () => {
    const err = await check().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnsafeRuntimeRoleError);
    expect((err as UnsafeRuntimeRoleError).problems).toContain('session_user "postgres" is a superuser');
  });

  it("fails for app_user while it is a member of pg_read_all_data / pg_write_all_data or has BYPASSRLS", async () => {
    await pg.exec("GRANT pg_read_all_data, pg_write_all_data TO app_user; ALTER ROLE app_user BYPASSRLS");
    try {
      const err = await asAppUserLogin(check).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UnsafeRuntimeRoleError);
      expect((err as UnsafeRuntimeRoleError).problems).toEqual(
        expect.arrayContaining([
          'session_user "app_user" has BYPASSRLS',
          'session_user "app_user" is a member of pg_read_all_data',
          'session_user "app_user" is a member of pg_write_all_data',
        ]),
      );
    } finally {
      await runMigrations({ pglite: pg });
    }
  });
});

describe("runMigrations hardens app_user on every run", () => {
  it("strips SUPERUSER / BYPASSRLS / CREATEDB / CREATEROLE and pg_*_all_data memberships", async () => {
    await pg.exec(`
      ALTER ROLE app_user SUPERUSER BYPASSRLS CREATEDB CREATEROLE;
      GRANT pg_read_all_data, pg_write_all_data TO app_user;`);
    await runMigrations({ pglite: pg }); // no pending journal migrations: only the hardening runs
    const role = await pg.query<Record<string, unknown>>(`
      select rolsuper, rolbypassrls, rolcreatedb, rolcreaterole,
             (select count(*)::int from pg_auth_members m where m.member = r.oid) as memberships
        from pg_roles r where rolname = 'app_user'`);
    expect(role.rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
      memberships: 0,
    });
    await expect(asAppUserLogin(check)).resolves.toBeUndefined();
  });
});
