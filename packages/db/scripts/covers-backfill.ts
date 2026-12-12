/**
 * `pnpm covers:backfill` — looks up covers for records no save ever looked up: those written before
 * covers existed, by `db:seed`, or while COVERS was off. Safe to run again: a record already looked up
 * for its current title, creator and year, or whose cover the person removed, is skipped; one whose
 * provider could not be reached is asked again. Lookups are paced per provider (about one a second
 * for Open Library), so a large shelf takes a while.
 *
 * Env (shell, then apps/web/.env.local): DATABASE_URL (app_user), DATABASE_URL_MIGRATIONS (owner, to
 * list user ids), COVERS (off → does nothing).
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCoverService, createPackRegistry } from "@core/domain";
import { createCoverFinder } from "@core/media";
import { defaultPacks } from "@core/packs";
import { closeDb, createDb } from "../src/client.ts";
import { DrizzleUnitOfWork } from "../src/unit-of-work.ts";
import { listUserIds } from "../src/users.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const envFile = resolve(repoRoot, "apps/web/.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile); // never overrides variables already set

if (process.env.COVERS === "off") {
  console.log("[covers:backfill] COVERS=off: nothing to do.");
  process.exit(0);
}
const appDbUrl = process.env.DATABASE_URL;
if (!appDbUrl) {
  console.error("[covers:backfill] set DATABASE_URL (the app_user connection)");
  process.exit(1);
}
const appDb = createDb({ url: appDbUrl });
const ownerDb = createDb({ url: process.env.DATABASE_URL_MIGRATIONS ?? appDbUrl });
try {
  const covers = createCoverService({
    uow: new DrizzleUnitOfWork(appDb),
    packs: createPackRegistry([...defaultPacks]),
    clock: { now: () => new Date() },
    finder: createCoverFinder(),
    log: (message) => console.warn(`[covers:backfill] ${message}`),
  });
  const totals = { users: 0, checked: 0, found: 0, none: 0, failed: 0 };
  for (const userId of await listUserIds(ownerDb)) {
    const r = await covers.syncMissing(userId);
    totals.users++;
    totals.checked += r.checked;
    totals.found += r.found;
    totals.none += r.none;
    totals.failed += r.failed;
  }
  console.log(
    `[covers:backfill] ${totals.users} user(s): looked up ${totals.checked} record(s): ` +
      `${totals.found} cover(s) found, ${totals.none} with no sure match, ` +
      `${totals.failed} not reached (run again later).`,
  );
  if (totals.failed > 0) process.exitCode = 2;
} finally {
  await closeDb(appDb);
  await closeDb(ownerDb);
}
