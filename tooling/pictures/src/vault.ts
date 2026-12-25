// The made-up vault as Obsidian sees it for the pictures: a copy in a temp folder with believable
// "changed" times, two waiting suggestions, the plugin and the starter types.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { suggestionPath, suggestionText } from "@core/vault";

export const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const DEMO = join(REPO, "tooling/pictures/demo");

/** The moment every picture is taken. The dates in the notes are around it, so they never go stale. */
export const NOW = new Date(2026, 11, 23, 16, 0);
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

/** Changed last, newest first. The rest changed three weeks ago. */
const RECENT = [
  "cooking/Weeknight Pad Thai.md",
  "study/problems/Longest Substring Without Repeating Characters.md",
  "people/Lukas Weber.md",
  "cooking/Mushroom and Leek Risotto.md",
  "study/patterns/Backtracking.md",
  "shelf/Piranesi.md",
  "cooking/Shakshuka.md",
  "people/Hannah Moore.md",
  "study/topics/Design a URL shortener.md",
  "cooking/Banana Blueberry Pancakes.md",
  "articles/The Tail End.md",
  "people/Priya Raman.md",
  "cooking/Pork Katsu Curry.md",
  "cooking/Beef Pho.md",
  "cooking/Slow-Cooked Beef Ragù.md",
  "cooking/Pork Carnitas Tacos.md",
  "cooking/Kimchi Fried Rice.md",
  "cooking/Chana Masala.md",
];

const SUGGESTIONS = [
  {
    note: "people/Priya Raman.md",
    from: "ChatGPT",
    why: "You said she and Mira moved to Bath last weekend.",
    made: hoursAgo(26).toISOString(),
    change: { before: 'location: "Bristol, UK"', after: 'location: "Bath, UK"' },
  },
  {
    note: "memory/The boiler loses pressure in cold weather.md",
    from: "Claude",
    why: "You said the engineer wants it at 1.2 bar, not 1.5.",
    made: hoursAgo(5).toISOString(),
    change: { before: "Top it up to 1.5 bar.", after: "Top it up to 1.2 bar." },
  },
];

const SETTINGS: Record<string, unknown> = {
  "app.json": { attachmentFolderPath: "attachments" },
  "appearance.json": { showRibbon: false, theme: "moonstone", enabledCssSnippets: ["pictures"] },
  "community-plugins.json": ["kibako"],
  // Their buttons don't fit over a sidebar this narrow.
  "core-plugins.json": { "file-explorer": true, bases: true, "global-search": false, bookmarks: false },
  "daily-notes.json": { folder: "journal" },
};

export function prepareVault(vault: string): void {
  cpSync(DEMO, vault, { recursive: true });
  const settings = join(vault, ".obsidian");
  mkdirSync(join(settings, "snippets"), { recursive: true });
  for (const [name, value] of Object.entries(SETTINGS))
    writeFileSync(join(settings, name), JSON.stringify(value));
  // The count is in the sidebar; in a picture the bar only covers the page.
  writeFileSync(join(settings, "snippets/pictures.css"), ".status-bar { display: none; }\n");
  execFileSync("pnpm", ["obsidian:install", vault], { cwd: REPO, stdio: ["ignore", "ignore", "inherit"] });

  mkdirSync(join(vault, "_suggestions"));
  for (const s of SUGGESTIONS) {
    if (!readFileSync(join(vault, s.note), "utf8").includes(s.change.before))
      throw new Error(`${s.note} no longer says: ${s.change.before}`);
    writeFileSync(join(vault, suggestionPath(s)), suggestionText(s));
  }
  const old = hoursAgo(24 * 20);
  for (const name of readdirSync(vault, { recursive: true, encoding: "utf8" }))
    if (name.endsWith(".md")) utimesSync(join(vault, name), old, old);
  RECENT.forEach((name, i) => {
    utimesSync(join(vault, name), hoursAgo(i * i + 1), hoursAgo(i * i + 1));
  });
}
