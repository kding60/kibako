/**
 * Database client factory (ADR-2). Both drivers support interactive transactions with the same
 * Drizzle API, which `withTenant` (RLS tenant scoping) requires. Never use `neon-http`.
 *
 *  - host ending in `neon.tech` → `@neondatabase/serverless` Pool (WebSocket)
 *  - otherwise (local Postgres, `pnpm db:dev` PGlite socket) → node-postgres Pool
 *
 * The in-process PGlite driver (tests, `db:dev` migrations) is deliberately NOT reachable from this
 * module, so the main `@core/db` entry never pulls PGlite into an app bundle: see
 * `@core/db/testing` (`createPgliteDb`) and `@core/db/migrate`.
 */
import { Pool as NeonPool, neonConfig } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import ws from "ws";

/** Driver-agnostic Drizzle database. Raw `execute()` results are driver-specific (use `.rows`). */
export type Db = PgDatabase<PgQueryResultHKT>;

export interface DbTarget {
  url: string;
}

export type DbDriver = "neon-serverless" | "node-postgres";

const closers = new WeakMap<Db, () => Promise<void>>();

/** Registers how `closeDb` releases a Db (used by the PGlite helpers, which own no pool). */
export function registerCloser(db: Db, close: () => Promise<void>): void {
  closers.set(db, close);
}

/** True when the connection string points at Neon (host `*.neon.tech`). */
export function isNeonUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return host === "neon.tech" || host.endsWith(".neon.tech");
}

export function driverFor(target: DbTarget): DbDriver {
  return isNeonUrl(target.url) ? "neon-serverless" : "node-postgres";
}

/**
 * An idle pooled client can die (server restart, Neon scale-to-zero, network blip); the pool then
 * emits 'error', which crashes the process if unhandled. Log it and let the pool replace the client.
 */
export function logPoolError(err: Error): void {
  console.error("[db] idle pool client error (connection discarded):", err.message);
}

export function createDb(target: DbTarget): Db {
  if (driverFor(target) === "neon-serverless") {
    if (typeof globalThis.WebSocket === "undefined") neonConfig.webSocketConstructor = ws;
    const pool = new NeonPool({ connectionString: target.url });
    pool.on("error", logPoolError);
    const db = drizzleNeon({ client: pool });
    closers.set(db, () => pool.end());
    return db;
  }
  const pool = new pg.Pool({ connectionString: target.url });
  pool.on("error", logPoolError);
  const db = drizzleNodePg({ client: pool });
  closers.set(db, () => pool.end());
  return db;
}

/** Ends the connection pool behind a Db created by `createDb` (no-op for an injected PGlite). */
export async function closeDb(db: Db): Promise<void> {
  const close = closers.get(db);
  closers.delete(db);
  await close?.();
}
