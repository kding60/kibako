/**
 * Tenant scoping (ADR-3, M0 finding in spec 00 §8). Every tenant transaction:
 *   1. `set local role app_user`  — REQUIRED in every environment: pglite-socket (db:dev) ignores
 *      the login user and the PGlite owner is a superuser that bypasses RLS. A no-op on Neon,
 *      where the runtime connection already is app_user.
 *   2. `set_config('app.current_user_id', userId, true)` — transaction-scoped tenant id read by
 *      the `tenant_isolation` RLS policies.
 * Both are transaction-scoped; never use session-level `SET` / `set_config(..., false)` (it leaks
 * across pooled connections on pglite-socket).
 *
 * The `tx` passed to `fn` must never escape it (reviewers check this).
 */
import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const MAX_USER_ID_LENGTH = 255;

function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) < 0x20) return true;
  return false;
}

/** Throws TypeError for anything that cannot be a Better Auth user id (bug, not expected input). */
export function assertValidUserId(userId: unknown): asserts userId is string {
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new TypeError("withTenant: userId must be a non-empty string");
  }
  if (userId.length > MAX_USER_ID_LENGTH || userId !== userId.trim() || hasControlChars(userId)) {
    throw new TypeError("withTenant: userId is malformed");
  }
}

export async function withTenant<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  assertValidUserId(userId);
  return db.transaction(async (tx) => {
    // One round-trip for both transaction-local GUCs (equivalent to `SET LOCAL ROLE app_user` +
    // `set_config('app.current_user_id', userId, true)`).
    await tx.execute(
      sql`select set_config('role', 'app_user', true), set_config('app.current_user_id', ${userId}, true)`,
    );
    return fn(tx);
  });
}
