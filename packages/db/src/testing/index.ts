/**
 * `@core/db/testing` — PGlite integration-test harness (spec 02 §6).
 *
 * One in-memory PGlite per test file; all migrations applied as the owner (PGlite's superuser
 * `postgres`). PGlite has a single session, so `db` and `ownerDb` share it: `db` is only safe
 * because every tenant transaction (`withTenant` / `DrizzleUnitOfWork`) runs
 * `SET LOCAL ROLE app_user`, which makes RLS apply. Never query app tables on `db` outside
 * `withTenant` in a test that means to exercise RLS; use `ownerDb` only for setup/inspection.
 */
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { type Db, registerCloser } from "../client.ts";
import { runMigrations } from "../migrate.ts";
import { APP_TABLE_NAMES } from "../schema/app.ts";
import { DrizzleUnitOfWork } from "../unit-of-work.ts";

// Internal tenant plumbing, exposed for RLS tests only (never exported from the main entry).
export { assertValidUserId, type Tx, withTenant } from "../tenant.ts";

/**
 * A Db on an in-process PGlite (the PGlite driver lives here, not in the main entry, so app bundles
 * never load it). The PGlite instance stays owned by the caller: `closeDb` on the result is a no-op.
 */
export function createPgliteDb(pglite: PGlite): Db {
  const db = drizzlePglite({ client: pglite });
  registerCloser(db, async () => undefined);
  return db;
}

export interface TestDb {
  /** Use only through withTenant / `uow` (they switch to app_user). */
  db: Db;
  /** Superuser owner connection (bypasses RLS): seeding and assertions only. */
  ownerDb: Db;
  uow: DrizzleUnitOfWork;
  /** Inserts a Better Auth `user` row (as owner) and returns its id. */
  seedUser(id?: string): Promise<string>;
  /** Truncates every app table and all users (call in beforeEach). */
  reset(): Promise<void>;
  close(): Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  const pglite = await PGlite.create();
  await runMigrations({ pglite });
  const db = createPgliteDb(pglite);
  const ownerDb = createPgliteDb(pglite);

  return {
    db,
    ownerDb,
    uow: new DrizzleUnitOfWork(db),
    async seedUser(id = randomUUID()) {
      await ownerDb.execute(sql`
        insert into "user" (id, name, email, email_verified, created_at, updated_at)
        values (${id}, ${`Test ${id}`}, ${`${id}@test.local`}, true, now(), now())`);
      return id;
    },
    async reset() {
      const tables = [...APP_TABLE_NAMES, "user"].map((t) => `"${t}"`).join(", ");
      await ownerDb.execute(sql.raw(`truncate ${tables} cascade`));
    },
    async close() {
      await pglite.close();
    },
  };
}

/** Rows of a raw `execute()` result (node-postgres, neon and PGlite all expose `.rows`). */
export function rowsOf<T>(result: unknown): T[] {
  if (typeof result === "object" && result !== null && "rows" in result && Array.isArray(result.rows)) {
    return result.rows as T[];
  }
  throw new TypeError("rowsOf: result has no rows array");
}
