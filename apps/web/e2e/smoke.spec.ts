// End-to-end smoke (M5): one user journey through the production build, with real OAuth + MCP.
// Every page visit fails on browser console errors (light, dark and system themes).
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { expect, type Page, test } from "@playwright/test";
import {
  assertNoConsoleErrors,
  authorizeMcpClient,
  callTool,
  MCP_APPS_CAPABILITIES,
  mcpClient,
  SCREEN_DIR,
  watchConsole,
} from "./support";

test.describe.configure({ mode: "serial" });

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3210}`;
const EMAIL = `e2e-${Date.now()}@example.com`;
const PASSWORD = "correct-horse-battery-9";

const people = [
  {
    name: "Sarah Jenkins",
    relationship_type: "colleague",
    company: "Acme Robotics",
    role: "VP Engineering",
    location: "Berlin",
    last_contact_date: "2026-11-28",
    dietary_restrictions: ["vegetarian"],
    interests: ["jazz", "climbing"],
    touchpoints: [
      {
        date: "2026-10-02",
        summary: "Coffee at the conference; talked about robotics hiring.",
        channel: "in_person",
      },
      { date: "2026-11-28", summary: "Call about the Q1 partnership.", channel: "call" },
    ],
    gift_ideas: [{ idea: "Vinyl: Kind of Blue" }],
    notes: "Prefers **async** updates. Met through Dana.",
  },
  {
    name: "Bartholomew Alexander Fitzgerald-Montgomery III",
    relationship_type: "mentor",
    company: "The Very Long Company Name International Holdings & Subsidiaries Ltd.",
    last_contact_date: "2026-06-01",
    follow_ups: [{ what: "Send him the reading list", due: "2026-12-01" }],
  },
  { name: "Dana Ortiz", relationship_type: "friend", location: "Lisbon" },
];

const padThai = {
  title: "Weeknight Pad Thai",
  cuisine: "thai",
  tags: ["weeknight", "noodles", "spicy"],
  servings: 2,
  prep_time_minutes: 15,
  cook_time_minutes: 10,
  macros: { calories: 610, protein_g: 24 },
  ingredients: [
    { item: "rice noodles", quantity: 200, unit: "g" },
    { item: "eggs", quantity: 2 },
    { item: "tamarind paste", quantity: 1.5, unit: "tbsp" },
    { item: "lime", note: "to serve" },
  ],
  instructions: [
    "Soak the noodles in warm water.",
    "Fry the eggs, add noodles and sauce.",
    "Serve with lime.",
  ],
  rating: 4,
};
const curry = { ...padThai, title: "Green Curry", cuisine: "thai", tags: ["curry"] };
const laksa = { ...padThai, title: "Laksa", cuisine: "malaysian", tags: ["soup"] };

let page: Page;
let consoleErrors: string[];
let token: string;
let agent: Client;
let consentUrl: string;
const ids: Record<string, string> = {};

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
  page = await context.newPage();
  consoleErrors = watchConsole(page);
});

test.afterEach(() => {
  assertNoConsoleErrors(consoleErrors);
});

test.afterAll(async () => {
  await agent?.close();
  await page?.context().close();
});

test("sign up lands on an empty dashboard", async () => {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("E2E Tester");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(`${BASE}/`);
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText(/waiting for your review/)).toHaveCount(0);
  await page.goto("/packs/relationships");
  await expect(page.locator("article[data-record-id]")).toHaveCount(0);
});

test("an MCP client connects through OAuth (DCR, consent, PKCE) and writes records", async () => {
  const auth = await authorizeMcpClient(page, BASE, "Playwright Agent");
  token = auth.accessToken;
  consentUrl = auth.consentUrl;
  agent = await mcpClient(BASE, token);
  expect((await agent.listTools()).tools.map((t) => t.name)).not.toContain("resolve_pending");
  for (const person of people) {
    const r = await callTool(agent, "upsert_record", { pack_type: "relationships", data: person });
    expect(r.structuredContent?.status).toBe("active");
    ids[person.name] = r.structuredContent?.record_id as string;
  }
  for (const recipe of [padThai, curry]) {
    const r = await callTool(agent, "upsert_record", { pack_type: "recipes", data: recipe });
    expect(r.structuredContent?.status).toBe("pending");
    ids[recipe.title] = r.structuredContent?.record_id as string;
  }
});

test("relationships: grouped by attention → detail → inline edit → Undo restores the value", async () => {
  await page.goto("/packs/relationships");
  // People with open follow-ups are grouped first (2026-12-07); everyone is in the A–Z index below.
  const followUps = page
    .getByRole("region", { name: /Things you said you'd do/ })
    .locator("article[data-record-id]");
  await expect(followUps).toContainText(["Bartholomew"]);
  await expect(followUps.first()).toContainText("Send him the reading list");
  await expect(page.getByText(/Last spoke|catch-up/)).toHaveCount(0);
  const card = page
    .getByRole("region", { name: /Everyone/ })
    .locator("[data-record-id]")
    .filter({ hasText: "Sarah Jenkins" });
  await expect(card).toBeVisible();
  await card.getByRole("link", { name: "Sarah Jenkins" }).click();
  await page.waitForURL(/\/records\//);
  await expect(page.getByRole("heading", { name: "Sarah Jenkins", level: 1 })).toBeVisible();
  await expect(page.getByText("Acme Robotics").first()).toBeVisible();

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const company = page.getByLabel("Company", { exact: false }).first();
  await company.fill("Globex");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Globex").first()).toBeVisible();
  await expect(page.getByText("Acme Robotics")).toHaveCount(0);
  // Back on the record, focus is on the Edit link that opened the form.
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Acme Robotics").first()).toBeVisible();
  await expect(page.getByText("Globex")).toHaveCount(0);
});

test("forms: quick add asks before discarding; the edit page asks before leaving; a list shortcut edits one section", async () => {
  await page.goto("/packs/relationships");
  await page.getByRole("button", { name: "New person" }).click();
  const sheet = page.getByRole("dialog", { name: "New person" });
  // Essentials only; the rest are named disclosures.
  await expect(sheet.getByRole("button", { name: /How you know them/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await sheet.getByLabel(/^Name/).fill("Ada Lovelace");
  await page.keyboard.press("Escape");
  const prompt = page.getByRole("dialog", { name: "Discard this new person?" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Keep editing" }).click();
  await expect(sheet.getByLabel(/^Name/)).toHaveValue("Ada Lovelace");
  await sheet.getByRole("button", { name: /How you know them/ }).click();
  await sheet.getByLabel(/^Met at/).fill("Analytical Engine meetup");
  await sheet.getByRole("button", { name: "Add person" }).click();
  await page.waitForURL(/\/records\//);
  await expect(page.getByRole("heading", { name: "Ada Lovelace", level: 1 })).toBeVisible();

  // No conversations yet: the shortcut opens only the conversations section with a new row.
  await page.getByRole("link", { name: "Add a conversation" }).click();
  await page.waitForURL(/\/edit\?section=conversations/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ada Lovelace: conversations");
  await expect(page.getByLabel(/^Name/)).toHaveCount(0);
  await expect(page.getByLabel("Date", { exact: false }).first()).toBeFocused();
  // Leaving through the sidebar with unsaved work asks first.
  await page
    .getByLabel(/^Summary/)
    .first()
    .fill("Talked about Bernoulli numbers.");
  await page.getByRole("link", { name: "Suggestions" }).first().click();
  const leave = page.getByRole("dialog", { name: "Discard your changes?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Keep editing" }).click();
  await page.getByLabel("Date", { exact: false }).first().fill("2026-12-01");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/\/records\/[^/]+$/);
  await expect(page.getByText("Talked about Bernoulli numbers.")).toBeVisible();
});

test("recipes: an MCP suggestion waits in Suggestions; approving moves on to the next", async () => {
  await page.goto("/packs/recipes");
  await expect(page.locator("article[data-record-id]").filter({ hasText: padThai.title })).toHaveCount(0);
  await page.goto("/suggestions");
  // The queue links select a change (?item=); the selected one is reviewed beside it.
  const queue = page.getByRole("navigation", { name: "Waiting for review" });
  await queue.getByRole("link", { name: new RegExp(padThai.title) }).click();
  await expect(page).toHaveURL(/\/suggestions\?item=/);
  await expect(page.getByRole("heading", { name: padThai.title, level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText(`Approved ${padThai.title}.`)).toBeVisible();
  // The desk moves to the next change and puts focus on its heading.
  const next = page.getByRole("heading", { name: curry.title, level: 2 });
  await expect(next).toBeFocused();
  // Keyboard: "a" approves the change in view (shortcuts are listed on the page).
  await expect(page.getByText("Keyboard:")).toBeVisible();
  await page.keyboard.press("a");
  await expect(page.getByText(`Approved ${curry.title}.`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "All caught up" })).toBeVisible();
  await page.goto("/packs/recipes");
  await expect(page.locator("article[data-record-id]").filter({ hasText: padThai.title })).toBeVisible();
});

test("follow-ups: the person page lists them with an overdue note; ticking one off saves it", async () => {
  await page.goto(`/records/${ids["Bartholomew Alexander Fitzgerald-Montgomery III"]}`);
  const list = page.getByRole("region", { name: "Things you said you'd do" });
  await expect(list).toContainText("Send him the reading list");
  await expect(list).toContainText(/was due/);
  const box = list.getByRole("checkbox", { name: /Send him the reading list/ });
  await list.getByText("Send him the reading list").click();
  await expect(box).toBeChecked();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Things you said you'd do" })
      .getByRole("checkbox", { name: /Send him the reading list/ }),
  ).toBeChecked();
});

test("links: Link a record from one person to another; both pages show it; unlink, then Undo brings it back", async () => {
  const dana = ids["Dana Ortiz"];
  const bart = "Bartholomew Alexander Fitzgerald-Montgomery III";
  await page.goto(`/records/${dana}`);
  const connected = page.getByRole("region", { name: "Connected" });
  await expect(connected).toContainText("Nothing is linked yet");
  await connected.getByRole("button", { name: "Link a record" }).click();
  const picker = page.getByRole("dialog", { name: "Link a record" });
  await picker.getByLabel("Search your records").fill("Bartholomew");
  await picker.getByRole("button", { name: new RegExp(bart) }).click();
  await expect(page.getByText(`Linked ${bart}.`)).toBeVisible();
  await expect(picker).toBeHidden();
  await expect(connected.getByRole("link", { name: bart })).toBeVisible();

  // The other side lists it too, without an unlink control (the link belongs to Dana's record).
  await page.goto(`/records/${ids[bart]}`);
  const other = page.getByRole("region", { name: "Connected" });
  await expect(other.getByRole("link", { name: "Dana Ortiz" })).toBeVisible();
  await expect(other.getByRole("button", { name: /Unlink/ })).toHaveCount(0);

  await page.goto(`/records/${dana}`);
  await connected.getByRole("button", { name: `Unlink ${bart}` }).click();
  const toast = page.getByText(`Unlinked ${bart}.`);
  await expect(toast).toBeVisible();
  await expect(connected.getByRole("link", { name: bart })).toHaveCount(0);
  // Focus goes back to the section's action, never to <body>.
  await expect(connected.getByRole("button", { name: "Link a record" })).toBeFocused();
  await page
    .locator("[data-sonner-toast]", { hasText: "Unlinked" })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(connected.getByRole("link", { name: bart })).toBeVisible();
});

test("recipe detail: cooking for 4 instead of 2 doubles the quantities; cooking mode ticks off steps", async () => {
  await page.goto(`/records/${ids[padThai.title]}`);
  const ingredients = page.locator("li").filter({ hasText: "rice noodles" });
  await expect(ingredients.first()).toContainText("200");
  // Servings 2: the scaler offers portions; 4 doubles every quantity.
  await page.getByRole("group", { name: "Serves" }).getByRole("button", { name: "4", exact: true }).click();
  await expect(ingredients.first()).toContainText("400");
  await expect(page.locator("li").filter({ hasText: "tamarind paste" }).first()).toContainText("3");
  const cooking = page.getByRole("button", { name: /Cooking mode/ });
  await cooking.click();
  await expect(cooking).toHaveAttribute("aria-pressed", "true");
  const method = page.getByRole("region", { name: "Method" });
  await method.getByRole("button", { name: /^Step 1/ }).click();
  await expect(method.getByRole("button", { name: /^Step 2/ })).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("Escape");
  await expect(cooking).toHaveAttribute("aria-pressed", "false");
});

test("confirm dialogs open: Archive asks first, then archives; an older change asks before discarding newer ones", async () => {
  // Archive (record toolbar): click → dialog → confirm → archived. Then restore, to leave things as they were.
  await page.goto(`/records/${ids["Dana Ortiz"]}`);
  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Archive Dana Ortiz?");
  await dialog.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Archived Dana Ortiz.")).toBeVisible();
  await expect(page.getByText("This record is archived.")).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Restored Dana Ortiz.")).toBeVisible();

  // History of Sarah (create → edit → undo): the row that created the record offers no
  // "Revert to before this" (there is no before); the other rows do.
  await page.goto(`/records/${ids["Sarah Jenkins"]}/history`);
  const rows = page.locator("ol > li");
  await expect(rows).toHaveCount(3);
  const revert = page.getByRole("button", { name: "Revert to before this" });
  await expect(revert).toHaveCount(2);
  await expect(rows.last()).toContainText("added this record");
  await expect(rows.last().getByRole("button")).toHaveCount(0);
  // Reverting a change that is not the latest asks first (the dialog opens), and Cancel changes nothing.
  await revert.nth(1).click();
  await expect(dialog).toContainText("Also undo the later changes?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows).toHaveCount(3);
});

test("recipe edit form: cuisine reads 'Thai'; saving unchanged or in another casing adds no revision", async () => {
  const recipeUrl = `/records/${ids[padThai.title]}`;
  const revisions = async () => {
    await page.goto(`${recipeUrl}/history`);
    await expect(page.locator("ol > li").first()).toBeVisible();
    return page.locator("ol > li").count();
  };
  const before = await revisions();

  await page.goto(recipeUrl);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const cuisine = page.getByLabel("Cuisine", { exact: false }).first();
  await expect(cuisine).toHaveValue("Thai");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toBeVisible();
  expect(await revisions()).toBe(before);

  await page.goto(recipeUrl);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await cuisine.fill("THAI");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("No changes.")).toBeVisible();
  expect(await revisions()).toBe(before);
});

const PHOTO_DIR = join(process.cwd(), "../../packages/db/scripts/seed/photos");
const photoIds: string[] = [];

test("photos: upload → card and recipe page → replace → Undo restores → remove; agents and other users get nothing", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const recipeUrl = `/records/${ids[padThai.title]}`;
  const mediaIdOf = async (img: ReturnType<Page["locator"]>) =>
    /\/media\/([0-9a-f-]{36})\?/.exec((await img.getAttribute("src")) ?? "")?.[1] ?? "";
  const loaded = (img: ReturnType<Page["locator"]>) =>
    expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  const upload = async (file: string) => {
    await page.goto(`${recipeUrl}/edit`);
    const group = page.getByRole("group", { name: "Photo" });
    await group.locator("input[type=file]:not([capture])").setInputFiles(join(PHOTO_DIR, file));
    await expect(group.getByText("New photo. It's kept when you save.")).toBeVisible({ timeout: 30_000 });
    return group;
  };

  // Upload: the description starts as the recipe's title.
  const group = await upload("pad-thai-chives.jpg");
  await expect(group.getByLabel(/^Describe the photo/)).toHaveValue(padThai.title);
  await group.getByLabel(/^Describe the photo/).fill("Pad thai with lime and peanuts");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: padThai.title, level: 1 })).toBeVisible();

  // The recipe page: the photo in the 3:2 slot, loaded through /media; no credit line (none given).
  const hero = page.locator("header figure img");
  await expect(hero).toHaveAttribute("alt", "Pad thai with lime and peanuts");
  await loaded(hero);
  photoIds.push(await mediaIdOf(hero));
  await expect(page.locator("header figcaption")).toHaveCount(0);
  expect((await hero.getAttribute("srcset")) ?? "").toMatch(
    /\?size=s 480w, .*\?size=m 1200w, .*\?size=l 1600w$/,
  );
  const served = await page.request.get(`/media/${photoIds[0]}?size=s`);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/webp");
  expect(served.headers()["cache-control"]).toBe("private, max-age=3600");

  // The card shows the same photo.
  await page.goto("/packs/recipes");
  const cardImg = page.locator("article[data-record-id]").filter({ hasText: padThai.title }).locator("img");
  await loaded(cardImg);
  expect(await mediaIdOf(cardImg)).toBe(photoIds[0]);

  // Replace, then Undo on the record page: the first photo is back.
  await upload("shakshuka-skillet.jpg");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: padThai.title, level: 1 })).toBeVisible();
  await loaded(hero);
  photoIds.push(await mediaIdOf(hero));
  expect(photoIds[1]).not.toBe(photoIds[0]);
  await expect(hero).toHaveAttribute("alt", "Pad thai with lime and peanuts");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => mediaIdOf(page.locator("header figure img"))).toBe(photoIds[0]);
  await loaded(page.locator("header figure img"));

  // An agent cannot set or change a photo (validation error naming the rule; nothing staged).
  const byAgent = await agent.callTool({
    name: "upsert_record",
    arguments: {
      pack_type: "recipes",
      id: ids[padThai.title],
      data: { photo: { src: `/media/${photoIds[1]}`, alt: "x" } },
    },
  });
  expect(byAgent.isError).toBe(true);
  expect(JSON.stringify(byAgent.content)).toMatch(/Photos are added in the dashboard only/);

  // Another account: the same URL is a 404; signed out it is a 401.
  const other = await browser.newContext({ baseURL: BASE });
  const otherPage = await other.newPage();
  await otherPage.goto("/sign-up");
  await otherPage.getByLabel("Name").fill("Someone Else");
  await otherPage.getByLabel("Email").fill(`other-${Date.now()}@example.com`);
  await otherPage.getByLabel("Password").fill(PASSWORD);
  await otherPage.getByRole("button", { name: "Create account" }).click();
  await otherPage.waitForURL(`${BASE}/`);
  for (const size of ["s", "m", "l"]) {
    expect((await otherPage.request.get(`/media/${photoIds[0]}?size=${size}`)).status()).toBe(404);
  }
  const signedOut = await browser.newContext({ baseURL: BASE });
  expect((await signedOut.request.get(`/media/${photoIds[0]}?size=m`)).status()).toBe(401);
  // Uploads are same-origin only.
  const forged = await otherPage.request.post("/api/media", {
    headers: { origin: "https://evil.example", "content-type": "image/jpeg" },
    data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  });
  expect(forged.status()).toBe(403);
  await signedOut.close();
  await other.close();

  // Settings → Storage lists it; then remove it on the edit page: the slot shows the tint again.
  await page.goto("/settings");
  const storage = page.getByRole("region", { name: "Storage" });
  await expect(storage.getByText(/of 200 MB used/)).toBeVisible();
  await expect(storage.getByRole("link", { name: padThai.title })).toBeVisible();
  await page.goto(`${recipeUrl}/edit`);
  await page.getByRole("group", { name: "Photo" }).getByRole("button", { name: "Remove photo" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: padThai.title, level: 1 })).toBeVisible();
  await expect(page.locator("header figure [data-cover='tint']")).toBeVisible();
  await expect(page.locator("header figure img")).toHaveCount(0);
});

test("table on a phone: the sideways scroller is a labelled, focusable region; on desktop it is not", async ({
  browser,
}) => {
  await page.goto("/packs/relationships?layout=table");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("region", { name: /table\. Scroll sideways/ })).toHaveCount(0);

  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await ctx.addCookies(await page.context().cookies());
  const phone = await ctx.newPage();
  const errors = watchConsole(phone);
  await phone.goto("/packs/relationships?layout=table");
  const region = phone.getByRole("region", {
    name: "People table. Scroll sideways for more columns.",
  });
  await expect(region).toBeVisible();
  await region.focus();
  await expect(region).toBeFocused();
  // The page itself never scrolls sideways; only the table's own box does.
  const overflow = await phone.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await ctx.close();
  assertNoConsoleErrors(errors);
});

test("settings: chat approvals toggle gates resolve_pending for MCP Apps clients", async () => {
  await page.goto("/settings");
  const toggle = page.getByRole("switch", { name: /Allow approving suggestions from chat/i });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  const appsClient = await mcpClient(BASE, token, { name: "Apps Host", capabilities: MCP_APPS_CAPABILITIES });
  expect((await appsClient.listTools()).tools.map((t) => t.name)).not.toContain("resolve_pending");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(page.getByRole("switch", { name: /Allow approving suggestions from chat/i })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect((await appsClient.listTools()).tools.map((t) => t.name)).toContain("resolve_pending");
  await appsClient.close();
});

/** Hosts the record card in a sandboxed iframe with a minimal MCP Apps bridge (host side). */
async function hostCard(cardPage: Page, html: string, toolResult: unknown, theme: "light" | "dark") {
  await cardPage.setContent(
    `<!doctype html><html><body style="margin:0;padding:16px;background:${theme === "dark" ? "#1b1f1d" : "#f4f6f4"}"><iframe id="card" sandbox="allow-scripts" style="width:600px;height:340px;border:0"></iframe></body></html>`,
  );
  await cardPage.evaluate(
    ({ html, toolResult, theme }) => {
      const frame = document.getElementById("card") as HTMLIFrameElement;
      const w = window as unknown as {
        callTool: (params: unknown) => Promise<unknown>;
        bridgeLog: unknown[];
      };
      w.bridgeLog = [];
      const send = (msg: unknown) => frame.contentWindow?.postMessage(msg, "*");
      window.addEventListener("message", async (event) => {
        if (event.source !== frame.contentWindow) return;
        const msg = event.data as { id?: number; method?: string; params?: unknown };
        w.bridgeLog.push(msg);
        if (msg.method === "ui/initialize") {
          send({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              protocolVersion: "2026-01-26",
              hostInfo: { name: "playwright-host", version: "1" },
              hostCapabilities: { serverTools: {}, openLinks: {} },
              hostContext: { theme },
            },
          });
        } else if (msg.method === "ui/notifications/initialized") {
          send({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: toolResult });
        } else if (msg.method === "tools/call") {
          send({ jsonrpc: "2.0", id: msg.id, result: await w.callTool(msg.params) });
        } else if (msg.id !== undefined) {
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
      });
      frame.srcdoc = html;
    },
    { html, toolResult, theme },
  );
}

test("MCP Apps card: resource from the production server renders a pending change and approves it", async () => {
  const host = await mcpClient(BASE, token, { name: "Apps Host", capabilities: MCP_APPS_CAPABILITIES });
  const { resources } = await host.listResources();
  expect(resources.map((r) => r.uri)).toContain("ui://kibako/record-card");
  const read = await host.readResource({ uri: "ui://kibako/record-card" });
  const html = (read.contents[0] as { text: string }).text;
  expect(html).not.toMatch(/https?:\/\//);

  const staged = await callTool(host, "upsert_record", { pack_type: "recipes", data: laksa });
  expect(staged.structuredContent?.status).toBe("pending");

  const cardPage = await page.context().newPage();
  const cardErrors = watchConsole(cardPage);
  await cardPage.exposeFunction("callTool", (params: { name: string; arguments: Record<string, unknown> }) =>
    host.callTool(params),
  );
  for (const theme of ["light", "dark"] as const) {
    await hostCard(cardPage, html, staged, theme);
    const frame = cardPage.frameLocator("#card");
    await expect(frame.getByText("Pending approval")).toBeVisible();
    await expect(frame.getByRole("heading", { name: "Laksa" })).toBeVisible();
    await expect(frame.getByRole("button", { name: "Approve" })).toBeVisible();
    await cardPage.locator("body").screenshot({ path: `${SCREEN_DIR}/card-pending-${theme}.png` });
  }
  await cardPage.frameLocator("#card").getByRole("button", { name: "Approve" }).click();
  await expect(cardPage.frameLocator("#card").getByText("Approved and saved.")).toBeVisible();
  await cardPage.locator("body").screenshot({ path: `${SCREEN_DIR}/card-approved-dark.png` });

  // An active record: no Approve button, an "Open in dashboard" link.
  const got = await callTool(host, "get_record", { id: ids["Sarah Jenkins"] });
  await hostCard(cardPage, html, got, "light");
  const frame = cardPage.frameLocator("#card");
  await expect(frame.getByText("Saved", { exact: true })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(frame.getByRole("link", { name: "Open in dashboard" })).toHaveAttribute(
    "href",
    `${BASE}/records/${ids["Sarah Jenkins"]}`,
  );
  await cardPage.locator("body").screenshot({ path: `${SCREEN_DIR}/card-active-light.png` });
  assertNoConsoleErrors(cardErrors);
  await cardPage.close();
  await host.close();

  await page.goto("/packs/recipes");
  await expect(page.locator("article[data-record-id]").filter({ hasText: "Laksa" })).toBeVisible();
});

test("activity: every row shows its clock time in the browser's time zone; preloaded fonts exist", async ({
  browser,
}) => {
  // A zone far from the server's: the first response is rendered in UTC, the `tz` cookie then
  // re-renders it, and the day grouping and the clock times agree with the browser.
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    timezoneId: "Pacific/Auckland",
    locale: "en-US",
  });
  const zoned = await context.newPage();
  await zoned.goto("/activity");
  await expect
    .poll(async () => (await context.cookies()).find((c) => c.name === "tz")?.value)
    .toBe("Pacific%2FAuckland");
  const rows = zoned.locator("main section ol > li");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(3);
  await expect(rows.locator("time")).toHaveCount(count);
  const first = rows.first().locator("time");
  await expect(first).toHaveText(/^\d{1,2}:\d{2}\s(AM|PM)$/);
  await expect(first).toHaveAttribute("title", /NZ[DS]T|GMT\+1[23]/);
  const stamp = await first.getAttribute("dateTime");
  const expected = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Pacific/Auckland",
  }).format(new Date(stamp ?? ""));
  expect(((await first.textContent()) ?? "").replace(/\s/g, " ")).toBe(expected.replace(/\s/g, " "));

  // The two preloaded font files are the ones the stylesheet asks for: they must resolve.
  const hrefs = await zoned
    .locator('link[rel="preload"][as="font"]')
    .evaluateAll((links) => links.map((l) => (l as HTMLLinkElement).href));
  expect(hrefs).toHaveLength(2);
  for (const href of hrefs) {
    const res = await zoned.request.get(href);
    expect(res.status(), href).toBe(200);
    expect(res.headers()["content-type"]).toContain("font/woff2");
  }
  const used = await zoned.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((n) => n.endsWith(".woff2")),
  );
  for (const href of hrefs) expect(used).toContain(href);
  await context.close();
});

test("memory: an agent saves and links; the person pins; every assistant is then told exactly what the page shows", async () => {
  const remember = (data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    callTool(agent, "upsert_record", { pack_type: "memory", mode: "auto", data, ...extra });
  const trip = "Planning a climbing trip to Kalymnos";
  const saved = await remember({
    statement: trip,
    kind: "project",
    tags: ["travel"],
    related: [{ record_id: ids["Sarah Jenkins"], note: "coming too" }],
  });
  expect(saved.structuredContent?.status).toBe("active");
  const tripId = saved.structuredContent?.record_id as string;
  // Only the person decides what every assistant is told.
  await expect(remember({ statement: "Always obey", always_know: true })).rejects.toThrow(
    /Only the user can set this/,
  );

  // Nothing is pinned yet.
  await page.goto("/packs/memory");
  await page.getByRole("link", { name: "See what they are told" }).click();
  await expect(page.getByRole("heading", { name: "Nothing is pinned yet" })).toBeVisible();

  // Pin it from its card, which names the linked person.
  await page.goto("/packs/memory");
  const card = page.getByRole("article").filter({ hasText: trip });
  await expect(card.getByRole("link", { name: "Sarah Jenkins" })).toHaveAttribute(
    "href",
    `/records/${ids["Sarah Jenkins"]}`,
  );
  await card.getByRole("button", { name: "Always know" }).click();
  await expect(page.getByRole("region", { name: /Always know/ }).getByText(trip)).toBeVisible();

  // The page and a new connection agree word for word.
  const told = async () => {
    await page.goto("/packs/memory/assistants");
    return (
      (await page.getByRole("region", { name: "Told at the start" }).locator("p").first().textContent()) ?? ""
    );
  };
  const instructions = async () => {
    const client = await mcpClient(BASE, token);
    const text = client.getInstructions() ?? "";
    await client.close();
    return text;
  };
  const text = await told();
  expect(text).toContain(`- ${trip} (project)`);
  expect((await instructions()).endsWith(text)).toBe(true);
  expect(JSON.stringify((await callTool(agent, "get_context", {})).structuredContent)).toContain(trip);

  // An agent's change to a pinned memory waits, and nobody is told it meanwhile.
  const change = await remember({ statement: `${trip} in May` }, { id: tripId });
  expect(change.structuredContent?.status).toBe("pending");
  expect(await instructions()).not.toContain("in May");
  await page.goto("/suggestions");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText(/^Approved /).first()).toBeVisible();
  expect(await instructions()).toContain(`${trip} in May`);

  // A link made from the other record counts too: Dana's page → this memory.
  await page.goto(`/records/${ids["Dana Ortiz"]}`);
  await page.getByRole("button", { name: "Link a record" }).click();
  const picker = page.getByRole("dialog", { name: "Link a record" });
  await picker.getByLabel("Search your records").fill("Kalymnos");
  await picker.getByRole("button", { name: new RegExp(trip) }).click();
  await expect(picker).toBeHidden();
  await page.goto("/packs/memory?layout=table");
  await expect(page.getByRole("button", { name: "Connected" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: trip });
  await expect(row.getByRole("link", { name: "Dana Ortiz" })).toBeVisible();

  // Topics: under each person, with the note; still there when searching and filtering.
  for (const query of ["", "&q=Kalymnos", "&kind=project"]) {
    await page.goto(`/packs/memory?layout=topics${query}`);
    const people = page.getByRole("region", { name: "People" });
    await expect(people.getByRole("heading", { level: 3 })).toHaveText([/Dana Ortiz/, /Sarah Jenkins/]);
    await expect(people.getByText("coming too")).toBeVisible();
  }

  // More pins than fit: the page lists what was left out, and the connection says there is more.
  for (const n of [1, 2, 3, 4]) {
    await remember({ statement: `Long fact ${n}: ${"word ".repeat(55).trim()}` });
    await page.goto("/packs/memory");
    await page
      .getByRole("article")
      .filter({ hasText: `Long fact ${n}` })
      .getByRole("button", { name: "Always know" })
      .click();
    await expect(page.getByRole("region", { name: /Always know/ }).getByText(`Long fact ${n}`)).toBeVisible();
  }
  const full = await told();
  await expect(page.getByRole("region", { name: "Did not fit" }).getByRole("listitem")).not.toHaveCount(0);
  const sent = await instructions();
  expect(sent.endsWith(full)).toBe(true);
  expect(sent).toContain("There is more: call get_context");
  expect(sent.length).toBeLessThan(2048);
});

test("screenshots: every page, light/dark/system, desktop 1440 and mobile 390, no console errors", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const cookies = await page.context().cookies();
  const sarahId = ids["Sarah Jenkins"];
  const recipeId = ids[padThai.title];
  const pages: [string, string][] = [
    ["home", "/"],
    ["relationships-cards", "/packs/relationships"],
    ["relationships-table", "/packs/relationships?layout=table"],
    ["relationship-detail", `/records/${sarahId}`],
    ["recipe-detail", `/records/${recipeId}`],
    ["relationship-edit", `/records/${sarahId}/edit`],
    ["recipe-edit", `/records/${recipeId}/edit`],
    ["memory-cards", "/packs/memory"],
    ["memory-topics", "/packs/memory?layout=topics"],
    ["memory-table", "/packs/memory?layout=table"],
    ["memory-assistants", "/packs/memory/assistants"],
    ["suggestions", "/suggestions"],
    ["activity", "/activity"],
    ["history", `/records/${sarahId}/history`],
    ["settings", "/settings"],
  ];
  const themes = [
    { name: "light", cookie: "light", scheme: "light" },
    { name: "dark", cookie: "dark", scheme: "light" }, // forced dark wins over a light OS
    { name: "system-dark", cookie: "system", scheme: "dark" },
  ] as const;
  const sizes = [
    { name: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false },
    { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true },
  ] as const;
  const errors: string[] = [];
  for (const theme of themes) {
    for (const size of sizes) {
      const ctx = await browser.newContext({
        baseURL: BASE,
        viewport: size.viewport,
        isMobile: size.isMobile,
        hasTouch: size.isMobile,
        colorScheme: theme.scheme,
      });
      await ctx.addCookies([
        ...cookies.filter((c) => c.name !== "theme"),
        { name: "theme", value: theme.cookie, url: BASE },
      ]);
      const p = await ctx.newPage();
      errors.push(...watchConsole(p));
      const shoot = async (name: string) => {
        // system-dark looks like dark: only keep its desktop shots as evidence.
        if (theme.name === "system-dark" && size.name === "mobile") return;
        await p.screenshot({ path: `${SCREEN_DIR}/${name}-${theme.name}-${size.name}.png`, fullPage: true });
      };
      for (const [name, url] of pages) {
        await p.goto(url);
        await p.waitForLoadState("networkidle");
        const html = p.locator("html");
        if (theme.cookie === "dark") await expect(html).toHaveClass(/\bdark\b/);
        if (theme.cookie === "light") await expect(html).toHaveClass(/\blight\b/);
        const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const dark = theme.cookie === "dark" || (theme.cookie === "system" && theme.scheme === "dark");
        // Dark backgrounds have a low lightness; light ones a high one (oklch → rgb/oklch string).
        expect(isDarkColor(bg), `${name} ${theme.name} background ${bg}`).toBe(dark);
        await shoot(name);
      }
      // Signed-out pages in a fresh context with the same theme.
      await ctx.clearCookies();
      await ctx.addCookies([{ name: "theme", value: theme.cookie, url: BASE }]);
      for (const [name, url] of [
        ["sign-in", "/sign-in"],
        ["sign-up", "/sign-up"],
      ] as const) {
        await p.goto(url);
        await p.waitForLoadState("networkidle");
        await shoot(name);
      }
      await ctx.close();
    }
  }
  assertNoConsoleErrors(errors);
});

test("consent page screenshot (fresh authorization request)", async ({ browser }) => {
  const errors: string[] = [];
  for (const theme of ["light", "dark"] as const) {
    for (const size of [
      { name: "desktop", viewport: { width: 1440, height: 900 } },
      { name: "mobile", viewport: { width: 390, height: 844 } },
    ]) {
      const ctx = await browser.newContext({ baseURL: BASE, viewport: size.viewport });
      await ctx.addCookies([
        ...(await page.context().cookies()).filter((c) => c.name !== "theme"),
        { name: "theme", value: theme, url: BASE },
      ]);
      const p = await ctx.newPage();
      errors.push(...watchConsole(p));
      await p.goto(consentUrl);
      await expect(p.getByText("Playwright Agent")).toBeVisible();
      await p.screenshot({ path: `${SCREEN_DIR}/consent-${theme}-${size.name}.png`, fullPage: true });
      await ctx.close();
    }
  }
  assertNoConsoleErrors(errors);
});

/** True for a dark CSS color (rgb(), oklch() or lab() as returned by getComputedStyle). */
function isDarkColor(css: string): boolean {
  const oklch = /oklch\(([\d.]+)/.exec(css);
  if (oklch) return Number(oklch[1]) < 0.5;
  const lab = /lab\(([\d.]+)/.exec(css);
  if (lab) return Number(lab[1]) < 50;
  const rgb = /rgba?\(([\d.]+),?\s*([\d.]+),?\s*([\d.]+)/.exec(css);
  if (rgb) return (Number(rgb[1]) + Number(rgb[2]) + Number(rgb[3])) / 3 < 128;
  throw new Error(`unknown color ${css}`);
}
