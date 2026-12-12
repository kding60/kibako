// Playwright smoke + visual run (`pnpm e2e`; not part of `pnpm test` / `pnpm check`: needs a browser,
// `npx playwright install chromium` once). Starts its own stack and never touches a running dev setup:
//   1. `pnpm db:dev` on a scratch PGlite dir (deleted first) and port E2E_DB_PORT (default 5434);
//   2. `next build && next start -p 3210` into a separate distDir (.next-e2e).
// Screenshots go to E2E_SCREENSHOT_DIR (default test-results/screens).
// ALLOW_UNSAFE_DB_ROLE=1: the production runtime-role guard refuses a superuser connection, and
// pglite-socket always logs in as the PGlite superuser `postgres` whatever DATABASE_URL says (spec 00
// §8 M0 finding c.2); RLS is still enforced because every tenant transaction does SET LOCAL ROLE app_user.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);
const DB_PORT = Number(process.env.E2E_DB_PORT ?? 5434);
const BASE_URL = `http://localhost:${PORT}`;
const DATA_DIR = process.env.E2E_PGLITE_DATA_DIR ?? join(tmpdir(), "kibako-e2e-pglite");
// Uploaded photos (spec 07): the local store in a scratch dir, never the repo's .data/media.
const MEDIA_DIR = process.env.E2E_MEDIA_DIR ?? join(tmpdir(), "kibako-e2e-media");

/** The public demo (spec 09): its account is seeded by e2e/demo.spec.ts before the journey. */
export const E2E_DEMO_EMAIL = "e2e-demo@example.com";

export const env = {
  NODE_ENV: "production",
  NEXT_DIST_DIR: ".next-e2e",
  DATABASE_URL: `postgres://app_user:app_user@127.0.0.1:${DB_PORT}/postgres`,
  DATABASE_URL_MIGRATIONS: `postgres://postgres@127.0.0.1:${DB_PORT}/postgres`,
  BETTER_AUTH_SECRET: "e2e-only-secret-0123456789abcdefghijklmnopqrstuvwxyz",
  BETTER_AUTH_URL: BASE_URL,
  APP_URL: BASE_URL,
  ALLOW_UNSAFE_DB_ROLE: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  MEDIA_STORE: "local",
  MEDIA_LOCAL_DIR: MEDIA_DIR,
  // Link previews fetch the open web (spec 08); the journey never depends on it.
  LINK_PREVIEWS: "off",
  COVERS: "off",
  DEMO_ACCOUNT_EMAIL: E2E_DEMO_EMAIL,
  // The journey signs up two people (tenant isolation), so sign-up stays open.
  SIGN_UP: "open",
};

export default defineConfig({
  testDir: "./e2e",
  // One server, one database, one user journey: run in order.
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium" }],
  // E2E_EXTERNAL_SERVER=1: reuse a stack you started yourself on the same ports (debugging).
  webServer: process.env.E2E_EXTERNAL_SERVER
    ? undefined
    : [
        {
          command: `rm -rf "${DATA_DIR}" "${MEDIA_DIR}" && pnpm --dir ../.. db:dev`,
          env: { PGLITE_DATA_DIR: DATA_DIR, DB_DEV_PORT: String(DB_PORT) },
          port: DB_PORT,
          reuseExistingServer: false,
          timeout: 60_000,
          stdout: "ignore",
        },
        {
          command: `next build && next start -p ${PORT}`,
          env,
          url: `${BASE_URL}/sign-in`,
          reuseExistingServer: false,
          timeout: 300_000,
          stdout: "ignore",
        },
      ],
});
