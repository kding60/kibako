/**
 * Programmatic migrator (spec 02 §5), `@core/db/migrate` subpath — kept out of the main entry (and
 * out of the Next bundle) because it reads files and can drive an in-process PGlite.
 * Applies every migration in packages/db/migrations (generated 0000/0002, hand-written
 * 0001_rls / 0003_privileges), then ALWAYS re-applies sql/harden-app-user.sql. Run as the OWNER.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import type { NeonDatabase } from "drizzle-orm/neon-serverless";
import { migrate as migrateNeon } from "drizzle-orm/neon-serverless/migrator";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { closeDb, createDb, type Db, driverFor } from "./client.ts";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../migrations", import.meta.url));

/** Role hardening (NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE, no pg_*_all_data membership). */
export const HARDEN_APP_USER_SQL = readFileSync(
  fileURLToPath(new URL("../sql/harden-app-user.sql", import.meta.url)),
  "utf8",
);

export type MigrationTarget = { url: string } | { pglite: PGlite };

export async function runMigrations(target: MigrationTarget): Promise<void> {
  const config = { migrationsFolder: MIGRATIONS_FOLDER };
  if ("pglite" in target) {
    const db = drizzlePglite({ client: target.pglite });
    await migratePglite(db, config);
    await hardenAppUser(db);
    return;
  }
  const db = createDb(target);
  try {
    // createDb picked the concrete driver from the same target, so these narrowings are exact.
    if (driverFor(target) === "neon-serverless") await migrateNeon(db as NeonDatabase, config);
    else await migrateNodePg(db as NodePgDatabase, config);
    await hardenAppUser(db);
  } finally {
    await closeDb(db);
  }
}

async function hardenAppUser(db: Pick<Db, "execute">): Promise<void> {
  await db.execute(sql.raw(HARDEN_APP_USER_SQL));
}
