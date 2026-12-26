// pnpm pictures [name …]: takes the pictures in docs/images, light and dark, from the made-up vault.
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suggestionText } from "@core/vault";
import type { Locator, Page } from "playwright-core";
import { frame } from "./frame.ts";
import { openObsidian } from "./obsidian.ts";
import { NOW, prepareVault, REPO } from "./vault.ts";

/** What these scripts use of Obsidian's own `app`, which is there in its window. */
interface Leaf {
  detach(): void;
  openFile(file: unknown): Promise<void>;
  getViewState(): { state?: Record<string, unknown> };
  setViewState(state: unknown): Promise<void>;
}
interface App {
  changeTheme(name: string): void;
  saveLocalStorage(key: string, value: unknown): void;
  commands: { executeCommandById(id: string): boolean };
  vault: { getAbstractFileByPath(path: string): unknown };
  workspace: {
    iterateRootLeaves(each: (leaf: Leaf) => void): void;
    getLeaf(kind: false | "split", direction?: "vertical"): Leaf;
    getLeavesOfType(type: string): Leaf[];
    setActiveLeaf(leaf: Leaf, options: { focus: boolean }): void;
    leftSplit: { expand(): void; collapse(): void; setSize(width: number): void };
    rightSplit: { collapse(): void; setSize(width: number): void };
  };
}
declare const app: App;

const SIDEBAR = 200;
const CHAT = 370;

/** A program that the chat takes for Claude Code. */
function standIn(): string {
  const file = join(temp, "claude");
  const answers = readFileSync(join(import.meta.dirname, "answers.mjs"), "utf8");
  // As a module, whatever the folder it is in says.
  writeFileSync(`${file}.mjs`, answers);
  writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${file}.mjs"\n`, { mode: 0o755 });
  return file;
}

interface Picture {
  /** The heading the page has. */
  title: string;
  /** The window, in the app's own pixels. */
  size: [width: number, height: number];
  sidebar?: boolean;
  go: () => Promise<void>;
  /** End the window this far below the element, whatever height `size` gave it. */
  end?: [below: () => Locator, by: number];
}

function pictures(page: Page): Record<string, Picture> {
  const main = page.locator(".mod-root");
  const section = (title: string) =>
    main
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
      .last();
  const item = (title: string, text: string) =>
    section(title).locator("li").filter({ hasText: text }).first();
  const command = (id: string) =>
    page.evaluate((c) => void app.commands.executeCommandById(c), `kibako:${id}`);
  const note = (path: string) =>
    page.evaluate(async (p) => {
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(p));
    }, path);
  const collection = (name: string) =>
    page.locator('[data-type="kibako-sidebar"]').getByText(name, { exact: true }).click();

  return {
    recipes: { title: "Recipes", size: [1360, 880], sidebar: true, go: () => collection("Recipes") },
    markdown: {
      title: "Weeknight Pad Thai",
      size: [1200, 1006],
      end: [() => item("Ingredients", "lime"), 30],
      // The same note twice: Obsidian's source mode on the left, Kibako's page on the right.
      go: () =>
        page.evaluate(async (path) => {
          const nap = () => new Promise((r) => setTimeout(r, 500));
          const file = app.vault.getAbstractFileByPath(path);
          const left = app.workspace.getLeaf(false);
          await left.openFile(file);
          await nap();
          await app.workspace.getLeaf("split", "vertical").openFile(file);
          await nap();
          app.workspace.setActiveLeaf(left, { focus: true });
          app.commands.executeCommandById("kibako:toggle-page");
          await nap();
          const editor = app.workspace.getLeavesOfType("markdown")[0];
          const view = editor?.getViewState();
          await editor?.setViewState({ ...view, state: { ...view?.state, mode: "source", source: true } });
        }, "cooking/Weeknight Pad Thai.md"),
    },
    recipe: {
      title: "Mushroom and Leek Risotto",
      size: [1080, 1100],
      end: [() => item("Ingredients", "thyme"), 30],
      go: async () => {
        await note("cooking/Mushroom and Leek Risotto.md");
        await main.getByRole("button", { name: /Cooking mode/ }).click();
        await main.getByRole("button", { name: "4", exact: true }).first().click();
        for (const done of ["arborio rice", "chestnut mushrooms"])
          await item("Ingredients", done).locator("button, input, label").first().click();
        await main
          .locator("li")
          .filter({ hasText: "Fry the mushrooms" })
          .last()
          .locator("button")
          .first()
          .click();
      },
    },
    shelf: { title: "Shelf", size: [1360, 880], sidebar: true, go: () => collection("Shelf") },
    person: {
      title: "Hannah Moore",
      size: [1080, 1044],
      end: [() => page.getByRole("heading", { name: "Things to remember", exact: true }).locator(".."), 36],
      go: () => note("people/Hannah Moore.md"),
    },
    study: {
      title: "Problems",
      size: [1360, 880],
      sidebar: true,
      end: [() => main.locator("li[data-record-id]").last(), 40],
      go: () => collection("Problems"),
    },
    problem: {
      title: "Longest Substring Without Repeating Characters",
      size: [1080, 1300],
      end: [() => main.locator("pre").last(), 40],
      go: () => note("study/problems/Longest Substring Without Repeating Characters.md"),
    },
    suggestions: {
      title: "Inbox",
      size: [900, 720],
      end: [() => main.locator(".kibako-pane ul > li").nth(1), 40],
      go: () => command("review-suggestions"),
    },
    journal: {
      title: "Journal",
      size: [1360, 880],
      sidebar: true,
      go: () => command("open-journal"),
    },
    home: {
      title: "Home",
      size: [1080, 1150],
      end: [() => main.locator(".kibako-pane li").last(), 40],
      go: () => command("open-home"),
    },
    table: {
      title: "",
      size: [1360, 820],
      sidebar: true,
      go: async () => {
        await collection("Recipes");
        await main.getByRole("button", { name: "Display" }).click();
        await main.getByRole("dialog").getByRole("button", { name: "Table", exact: true }).click();
      },
    },
    // Last: it changes the vault.
    hero: {
      title: "People",
      size: [1360, 880],
      sidebar: true,
      go: async () => {
        await collection("People");
        await page.evaluate((program) => {
          app.saveLocalStorage("kibako-claude-path", program);
          for (const other of ["backlink", "outgoing-link", "tag", "outline", "all-properties"])
            for (const leaf of app.workspace.getLeavesOfType(other)) leaf.detach();
        }, standIn());
        await command("ask");
        await page.evaluate((width) => app.workspace.rightSplit.setSize(width), CHAT);
        const chat = page.locator('[data-type="kibako-ask"]');
        const ask = async (words: string) => {
          await chat.getByLabel("Ask Kibako AI").fill(words);
          await chat.getByLabel("Ask Kibako AI").press("Enter");
        };
        await ask("Whose birthday is next?");
        await chat.getByRole("button", { name: "Copy the answer" }).waitFor();
        const path = "people/Hannah Moore.md";
        const book = "Lend her Demon Copperhead";
        const why = "You said you lent it to her.";
        const made = new Date(NOW.getTime() + 3_600_000).toISOString();
        const change = { before: `- [ ] ${book}`, after: `- [x] ${book}` };
        writeFileSync(
          join(vault, "_suggestions/chat.md"),
          suggestionText({ note: path, from: "Claude", why, made, change }),
        );
        await ask("Went swimming with Hannah today, and lent her Demon Copperhead.");
        await chat.getByRole("button", { name: "Approve" }).waitFor();
      },
    },
  };
}

/** One tab, nothing beside it but the sidebar when it is wanted, and Home in it. */
async function startOver(page: Page, sidebar: boolean): Promise<void> {
  await page.evaluate(
    ({ sidebar, width }) => {
      const { workspace } = app;
      const leaves: Leaf[] = [];
      // In braces: a value given back would end the walk early.
      workspace.iterateRootLeaves((leaf) => {
        leaves.push(leaf);
      });
      for (const leaf of leaves.slice(1)) leaf.detach();
      workspace.rightSplit.collapse();
      if (sidebar) {
        workspace.leftSplit.expand();
        workspace.leftSplit.setSize(width);
      } else workspace.leftSplit.collapse();
      app.commands.executeCommandById("kibako:open-home");
    },
    { sidebar, width: SIDEBAR },
  );
  await page.waitForTimeout(600);
}

/** Fonts and the photos in view are there, and nothing is focused, selected or announced. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    getSelection()?.removeAllRanges();
    for (const notice of document.querySelectorAll(".notice")) notice.remove();
    await document.fonts.ready;
    // A photo further down is only loaded when it is scrolled to: waiting for it would never end.
    const seen = [...document.images].filter((i) => {
      const box = i.getBoundingClientRect();
      return box.width > 0 && box.top < innerHeight && box.bottom > 0;
    });
    await Promise.all(seen.map((i) => i.decode().catch(() => {})));
  });
  await page.waitForTimeout(400);
}

const temp = realpathSync(mkdtempSync(join(tmpdir(), "kibako-pictures-")));
const vault = join(temp, "Notebook"); // the name the pictures show
let close = async () => {};
try {
  prepareVault(vault);
  const obsidian = await openObsidian(vault, join(temp, "profile"));
  close = obsidian.close;
  const { page } = obsidian;
  const all = pictures(page);
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((name) => !(name in all));
  if (unknown.length > 0) throw new Error(`No picture called ${unknown}. There are: ${Object.keys(all)}`);

  const cdp = await page.context().newCDPSession(page);
  // The window is on the person's screen: a stray click of theirs must not end up in a picture.
  const ignoreInput = (ignore: boolean) => cdp.send("Input.setIgnoreInputEvents", { ignore });
  const resize = async (width: number, height: number) => {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await page.waitForTimeout(400);
  };
  const framing: Promise<void>[] = [];
  for (const [name, picture] of Object.entries(all)) {
    if (wanted.length > 0 && !wanted.includes(name)) continue;
    const [width, height] = picture.size;
    await resize(width, height);
    await ignoreInput(false);
    await startOver(page, picture.sidebar ?? false);
    await picture.go();
    await page.mouse.move(0, 0);
    await ignoreInput(true);
    await page.waitForTimeout(700);
    // Twice: a page can lay itself out again once its window is shorter.
    for (let i = 0; picture.end && i < 2; i++) {
      const [below, by] = picture.end;
      const box = await below().boundingBox();
      if (!box) throw new Error(`${name}: what the picture should end with is not on the page`);
      await resize(width, Math.round(box.y + box.height + by));
    }
    for (const dark of [false, true]) {
      await page.evaluate((theme) => app.changeTheme(theme), dark ? "obsidian" : "moonstone");
      await settle(page);
      if (picture.title) await page.locator(".mod-root h1", { hasText: picture.title }).last().waitFor();
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      const file = join(REPO, "docs/images", `${name}${dark ? "-dark" : ""}.webp`);
      framing.push(frame(Buffer.from(data, "base64"), width, dark, file));
    }
    console.log(`took ${name}`);
  }
  await Promise.all(framing);
} finally {
  await close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(); // the connection to Obsidian would keep this running
