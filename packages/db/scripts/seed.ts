/**
 * `pnpm db:seed` — creates a demo account with sample relationships, recipes, history and pending
 * changes. Run it explicitly; it never runs on app or database startup. Idempotent: an existing
 * account with the same email is left untouched.
 *
 * `pnpm db:seed --reset` first deletes that one account (and, by cascade, only its data), then
 * seeds it again: other accounts are untouched. Refused on Neon unless SEED_ALLOW_REMOTE_RESET=1.
 *
 * Env (read from the shell, then apps/web/.env.local for anything unset):
 *   DATABASE_URL              app_user connection (tenant data goes through RLS)
 *   DATABASE_URL_MIGRATIONS   owner connection for the auth tables (default: DATABASE_URL)
 *   APP_URL                   used in record links (default http://localhost:3000)
 *   SEED_EMAIL                default demo@example.com
 *   SEED_PASSWORD             default demo-password-123 locally; REQUIRED (12+ chars) on Neon
 *   SEED_NAME                 default "Demo User"
 *   MEDIA_STORE, MEDIA_LOCAL_DIR, R2_*   where the demo photos are uploaded (spec 07 §7); default
 *                             the local store in <repo>/.data/media, like the app
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackRegistry, createServices, MediaService } from "@core/domain";
import { createMediaStore, Parse5MetaReader, parseMediaConfig, SharpImageProcessor } from "@core/media";
import { defaultPacks } from "@core/packs";
import { sql } from "drizzle-orm";
import { closeDb, createDb, isNeonUrl } from "../src/client.ts";
import { DrizzleUnitOfWork } from "../src/unit-of-work.ts";
import { FixtureLinkFetcher } from "./seed/link-pages.ts";
import { seedDemo } from "./seed/seed-demo.ts";

const envFile = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile); // never overrides variables already set

const fail = (message: string): never => {
  console.error(`[db:seed] ${message}`);
  process.exit(1);
};

const appDbUrl = process.env.DATABASE_URL ?? fail("set DATABASE_URL (the app_user connection)");
const ownerUrl = process.env.DATABASE_URL_MIGRATIONS ?? appDbUrl;
const remote = isNeonUrl(appDbUrl) || isNeonUrl(ownerUrl);
const email = process.env.SEED_EMAIL ?? "demo@example.com";
const password =
  process.env.SEED_PASSWORD ??
  (remote
    ? fail("SEED_PASSWORD is required when seeding Neon (no default password remotely)")
    : "demo-password-123");
if (remote && password.length < 12) fail("SEED_PASSWORD must be at least 12 characters on Neon");

const reset = process.argv.includes("--reset");
if (reset && remote && process.env.SEED_ALLOW_REMOTE_RESET !== "1") {
  fail("--reset on Neon deletes a real account; set SEED_ALLOW_REMOTE_RESET=1 if you mean it");
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const mediaConfig = parseMediaConfig(process.env, repoRoot);
const mediaStore = createMediaStore(mediaConfig);
const imageProcessor = new SharpImageProcessor();

const appDb = createDb({ url: appDbUrl });
const ownerDb = createDb({ url: ownerUrl });
try {
  if (reset) {
    // Uploaded photos first (spec 07 §4.7): rows would cascade with the user, objects would not.
    const found = await ownerDb.execute(sql`select id from "user" where lower(email) = lower(${email})`);
    const rows = (found as unknown as { rows: { id: string }[] }).rows;
    for (const { id } of rows) {
      const uow = new DrizzleUnitOfWork(appDb);
      const services = createServices({
        uow,
        packs: createPackRegistry([...defaultPacks]),
        clock: { now: () => new Date() },
        ids: { uuid: () => crypto.randomUUID() },
        appUrl: "http://localhost",
      });
      const media = new MediaService({
        uow,
        packs: createPackRegistry([...defaultPacks]),
        clock: { now: () => new Date() },
        ids: { uuid: () => crypto.randomUUID() },
        store: mediaStore,
        processor: imageProcessor,
        records: services.records,
      });
      const { deleted } = await media.purgeUser(id);
      console.log(`[db:seed] --reset: deleted ${deleted} stored photo(s) of ${email}.`);
    }
    // Tenant tables cascade from "user" (spec 02), so this removes exactly this account's data.
    await ownerDb.execute(sql`delete from "user" where email = ${email}`);
    console.log(`[db:seed] --reset: removed ${email} and its data (if it existed).`);
  }
  const result = await seedDemo({
    ownerDb,
    uow: new DrizzleUnitOfWork(appDb),
    packs: defaultPacks,
    email,
    password,
    name: process.env.SEED_NAME ?? "Demo User",
    appUrl: process.env.APP_URL ?? "http://localhost:3000",
    media: { store: mediaStore, processor: imageProcessor },
    // Previews from bundled pages: seeding never fetches anything (spec 08 §8).
    linkPreviews: { fetcher: new FixtureLinkFetcher(), reader: new Parse5MetaReader() },
  });
  console.log(`[db:seed] photos stored in the ${mediaConfig.store} media store.`);
  if (result.status === "exists") {
    console.log(`[db:seed] ${email} already exists; nothing changed.`);
  } else {
    console.log(`[db:seed] created ${email}: ${result.records} records, ${result.pending} pending changes.`);
    if (!process.env.SEED_PASSWORD) console.log(`[db:seed] sign in with ${email} / ${password}`);
  }
} finally {
  await closeDb(appDb);
  await closeDb(ownerDb);
}
