import { defineConfig } from "drizzle-kit";

// `pnpm db:generate` only diffs the schema (no connection). The URL is used by drizzle-kit
// commands that connect (studio/introspect); runtime migrations use scripts/migrate.ts.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: {
    url:
      process.env.DATABASE_URL_MIGRATIONS ??
      process.env.DATABASE_URL ??
      "postgres://postgres@127.0.0.1:5433/postgres",
  },
});
