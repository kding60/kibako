/**
 * `pnpm media:gc` — deletes uploads never saved into a record (after 24 h) and photos held only for
 * undo (30 days after they were replaced or removed), objects first, then rows (spec 07 §4.6).
 * Cron-ready: run it daily (a Vercel cron route would call `MediaService.collectGarbage` per user
 * the same way).
 *
 * Env (shell, then apps/web/.env.local): DATABASE_URL (app_user), DATABASE_URL_MIGRATIONS (owner, to
 * list user ids), MEDIA_STORE / MEDIA_LOCAL_DIR / R2_* (spec 07 §7), MEDIA_QUOTA_MB (unused here).
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackRegistry, createServices, MediaService } from "@core/domain";
import { createMediaStore, parseMediaConfig, SharpImageProcessor } from "@core/media";
import { defaultPacks } from "@core/packs";
import { closeDb, createDb } from "../src/client.ts";
import { DrizzleUnitOfWork } from "../src/unit-of-work.ts";
import { listUserIds } from "../src/users.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const envFile = resolve(repoRoot, "apps/web/.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile); // never overrides variables already set

const appDbUrl = process.env.DATABASE_URL;
if (!appDbUrl) {
  console.error("[media:gc] set DATABASE_URL (the app_user connection)");
  process.exit(1);
}
const config = parseMediaConfig(process.env, repoRoot);
const appDb = createDb({ url: appDbUrl });
const ownerDb = createDb({ url: process.env.DATABASE_URL_MIGRATIONS ?? appDbUrl });
try {
  const uow = new DrizzleUnitOfWork(appDb);
  const packs = createPackRegistry([...defaultPacks]);
  const deps = { uow, packs, clock: { now: () => new Date() }, ids: { uuid: () => crypto.randomUUID() } };
  const media = new MediaService({
    ...deps,
    store: createMediaStore(config),
    processor: new SharpImageProcessor(),
    records: createServices({ ...deps, appUrl: "http://localhost" }).records,
    limits: { quotaBytes: config.quotaBytes },
  });
  const totals = { users: 0, deleted: 0, freedBytes: 0, failed: 0, reattached: 0 };
  for (const userId of await listUserIds(ownerDb)) {
    const r = await media.collectGarbage(userId);
    totals.users++;
    totals.deleted += r.deleted;
    totals.freedBytes += r.freedBytes;
    totals.failed += r.failed;
    totals.reattached += r.reattached;
  }
  console.log(
    `[media:gc] ${config.store} store, ${totals.users} user(s): deleted ${totals.deleted} photo(s) ` +
      `(${(totals.freedBytes / 1024 / 1024).toFixed(1)} MB), ${totals.failed} left for the next run, ` +
      `${totals.reattached} re-attached.`,
  );
  if (totals.failed > 0) process.exitCode = 2;
} finally {
  await closeDb(appDb);
  await closeDb(ownerDb);
}
