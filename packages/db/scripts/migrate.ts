/**
 * `pnpm db:migrate` — applies all migrations (and the app_user hardening) as the owner role.
 * Connection: DATABASE_URL_MIGRATIONS (owner) ?? DATABASE_URL_UNPOOLED (what Vercel's Neon
 * integration sets: the direct, non-pooled host) ?? DATABASE_URL.
 */
import { driverFor } from "../src/client.ts";
import { runMigrations } from "../src/migrate.ts";

const url =
  process.env.DATABASE_URL_MIGRATIONS || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error(
    "[db:migrate] set DATABASE_URL_MIGRATIONS (owner role), DATABASE_URL_UNPOOLED or DATABASE_URL",
  );
  process.exit(1);
}
await runMigrations({ url });
console.log(`[db:migrate] migrations applied (${driverFor({ url })})`);
