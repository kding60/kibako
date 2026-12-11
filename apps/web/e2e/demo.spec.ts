// The public demo journey (spec 09): /demo → browse → Edit opens the demo dialog → a write that
// reaches the server is refused → Exit demo. The demo account is seeded first with `pnpm db:seed`
// against the e2e database (explicit env only: never the developer's .env.local values).
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_DEMO_EMAIL, env } from "../playwright.config";
import { assertNoConsoleErrors, SCREEN_DIR, watchConsole } from "./support";

test.describe.configure({ mode: "serial" });

const BANNER = "You're looking around a demo. Changes aren't saved — run your own Kibako to keep notes.";
const DIALOG = "This is a demo. Run your own Kibako to keep notes.";

test.beforeAll(() => {
  execFileSync("pnpm", ["--dir", "../..", "db:seed"], {
    stdio: "ignore",
    timeout: 120_000,
    env: {
      ...process.env,
      DATABASE_URL: env.DATABASE_URL,
      DATABASE_URL_MIGRATIONS: env.DATABASE_URL_MIGRATIONS,
      APP_URL: env.APP_URL,
      SEED_EMAIL: E2E_DEMO_EMAIL,
      SEED_PASSWORD: "e2e-demo-password-123",
      MEDIA_STORE: "local",
      MEDIA_LOCAL_DIR: env.MEDIA_LOCAL_DIR,
      R2_ACCOUNT_ID: "",
      R2_ACCESS_KEY_ID: "",
      R2_SECRET_ACCESS_KEY: "",
      R2_BUCKET: "",
    },
  });
});

test("demo: enter from sign-in → browse → Edit asks → server refuses writes → exit", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = watchConsole(page);

  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Look around the demo" }).click();
  await page.waitForURL(/\/$/);
  const banner = page.getByRole("region", { name: "Demo" });
  await expect(banner).toContainText(BANNER);
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

  // Browse: a recipe reads normally.
  await page
    .getByRole("link", { name: /Recipes/ })
    .first()
    .click();
  await page.locator('a[href^="/records/"]').first().click();
  await page.waitForURL(/\/records\//);
  await expect(banner).toBeVisible();

  // Edit stays visible and asks instead of navigating.
  const url = page.url();
  await page.getByRole("link", { name: /^Edit/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(DIALOG);
  await expect(dialog.getByRole("link", { name: /^Run your own/ })).toBeVisible();
  await page.screenshot({ path: `${SCREEN_DIR}/demo-edit-dialog.png` });
  await dialog.getByRole("button", { name: "Keep looking" }).click();
  await expect(dialog).toHaveCount(0);
  expect(page.url()).toBe(url);

  // The server refuses even when the client is bypassed.
  const upload = await page.request.post("/api/media", {
    headers: { origin: env.APP_URL, "content-type": "image/jpeg" },
    data: Buffer.from([0xff, 0xd8, 0xff]),
  });
  expect(upload.status()).toBe(403);
  expect(await upload.json()).toMatchObject({ error: { code: "READ_ONLY_DEMO" } });
  const account = await page.request.post("/api/auth/update-user", {
    headers: { origin: env.APP_URL },
    data: { name: "Mine now" },
  });
  expect(account.status()).toBe(403);

  // Password sign-in for the demo account is refused like any wrong password.
  const signIn = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: env.APP_URL },
    data: { email: E2E_DEMO_EMAIL, password: "e2e-demo-password-123" },
  });
  expect(signIn.status()).toBe(401);

  // Exit ends the demo session.
  await banner.getByRole("button", { name: "Exit demo" }).click();
  // Back on the showcase's landing page (`/` without a session), which leads into the demo again.
  await page.waitForURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "A second brain your AI assistant keeps for you",
  );
  await expect(page.getByRole("link", { name: "Look around the demo" })).toHaveAttribute("href", "/demo");
  await expect(page.getByRole("region", { name: "Demo" })).toHaveCount(0);

  // Every screenshot the page can show (light/dark, phone/wide, lazy or not) exists.
  const shots = await page.evaluate(() => {
    const urls = new Set<string>();
    for (const el of document.querySelectorAll("main img, main source")) {
      const set = el.getAttribute("srcset") ?? "";
      for (const part of set.split(",")) {
        const url = part.trim().split(/\s+/)[0];
        if (url) urls.add(url);
      }
      const src = el.getAttribute("src");
      if (src) urls.add(src);
    }
    return [...urls];
  });
  expect(shots.length).toBeGreaterThan(10);
  for (const url of shots) expect((await page.request.get(url)).status(), url).toBe(200);

  // "Run your own" stays on the site: the short guide with the one deploy button.
  await page.getByRole("link", { name: "Run your own" }).click();
  await page.waitForURL(/\/run-your-own$/);
  await expect(page.getByRole("link", { name: /^Deploy to Vercel/ }).first()).toHaveAttribute(
    "href",
    /^https:\/\/vercel\.com\/new\/clone\?/,
  );

  assertNoConsoleErrors(errors);
  await context.close();
});
