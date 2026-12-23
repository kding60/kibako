/**
 * `pnpm vault:export <folder> [--email you@example.com]` — writes an account's records as notes into
 * an Obsidian vault (or any folder). Reads the database and photo store, changes neither, and never
 * overwrites a file: run it again and it only adds what is missing.
 *
 * Env (shell, then apps/web/.env.local): DATABASE_URL (app_user), DATABASE_URL_MIGRATIONS (owner, to
 * find the account), MEDIA_STORE / MEDIA_LOCAL_DIR / R2_*.
 */
import { existsSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createPackRegistry } from "@core/domain";
import { createMediaStore, parseMediaConfig } from "@core/media";
import { defaultPacks } from "@core/packs";
import { closeDb, createDb } from "../src/client.ts";
import { findUserEmail, findUserIdByEmail } from "../src/demo-sessions.ts";
import { DrizzleUnitOfWork } from "../src/unit-of-work.ts";
import { listUserIds } from "../src/users.ts";
import { exportVault } from "./vault-export/export.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const envFile = resolve(repoRoot, "apps/web/.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile); // never overrides variables already set

const fail = (message: string): never => {
  console.error(`[vault:export] ${message}`);
  process.exit(1);
};

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  allowPositionals: true,
  options: { email: { type: "string" } },
});
const target = positionals[0] ?? fail("usage: pnpm vault:export <folder> [--email you@example.com]");
const vault = resolve(process.env.INIT_CWD ?? process.cwd(), target);
if (!existsSync(vault) || !statSync(vault).isDirectory()) fail(`there is no folder at ${vault}`);
const appDbUrl = process.env.DATABASE_URL ?? fail("set DATABASE_URL (the app_user connection)");

const appDb = createDb({ url: appDbUrl });
const ownerDb = createDb({ url: process.env.DATABASE_URL_MIGRATIONS ?? appDbUrl });
try {
  const userId = await account(values.email);
  const { written, photos, kept, notes } = await exportVault({
    uow: new DrizzleUnitOfWork(appDb),
    packs: createPackRegistry([...defaultPacks]),
    store: createMediaStore(parseMediaConfig(process.env, repoRoot)),
    userId,
    vault,
    starterTypes: resolve(repoRoot, "packages/vault/types"),
  });
  const total = Object.values(written).flat().length;
  console.log(`[vault:export] wrote ${total} note(s) and ${photos} photo(s) into ${vault}`);
  for (const [type, paths] of Object.entries(written)) console.log(`  ${paths.length} ${type}`);
  for (const path of kept) console.log(`  kept ${path}: already in the vault`);
  for (const note of notes) console.log(`  note: ${note}`);
} catch (e) {
  console.error(`[vault:export] ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await closeDb(appDb);
  await closeDb(ownerDb);
}

async function account(email: string | undefined): Promise<string> {
  if (email) {
    const id = await findUserIdByEmail(ownerDb, email);
    if (!id) throw new Error("there is no account with that email");
    return id;
  }
  const ids = await listUserIds(ownerDb);
  if (ids.length === 1 && ids[0]) return ids[0];
  const emails = await Promise.all(ids.map((id) => findUserEmail(ownerDb, id)));
  throw new Error(`say which account with --email: ${emails.join(", ") || "there are none yet"}`);
}
