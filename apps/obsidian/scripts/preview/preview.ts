// pnpm preview <type or note> …: the plugin's pages in a browser without a window, for looking at a change.
//   pnpm preview recipe "cooking/Beef Pho.md" sidebar journal journal:Learned journal:calendar
//   pnpm preview inbox:4 inbox:2+nofolder sidebar:0+pinned   (so many suggestions wait; no inbox folder; notes pinned)
//   pnpm preview home:2 category:Study other
//   pnpm preview change:value change:words change:list change:plain change:picture change:label change:old change:code   (a suggestion, in its note)
//   pnpm preview ask ask:left ask:busy ask:queue ask:chat ask:code ask:again ask:failed ask:files ask:sent ask:web ask:helpers ask:other ask:past ask:none ask:off ask:/ "ask:/model " ask:@
//   pnpm preview recipe:list+compact stock:compact shelf:small recipe:bare recipe:display   (what Display can do)
// Takes each from the made-up vault, wide and narrow, light and dark, and prints where the pictures are.
// Without suggestions at the top of a note's own page, and with tables and callouts only roughly as Obsidian draws them.
// Everything Obsidian draws itself needs `pnpm pictures`. Needs Google Chrome.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { noteTypeOf, parseNote, parseTypeFile } from "@core/vault";
import { readVault } from "@core/vault/disk";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { pluginCss } from "../build.ts";
import type { Vault } from "./page.tsx";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "../../../..");
const DEMO = join(REPO, "tooling/pictures/demo");
const TYPES = join(REPO, "packages/vault/types");
const WIDTHS = { wide: 1080, narrow: 390 };
const SIDEBAR = { side: 260 };
const ASK = { side: 320 };

const wanted = process.argv.slice(2).filter((arg) => arg !== "--");
if (wanted.length === 0) {
  console.error('Usage: pnpm preview <type or note> …   e.g. pnpm preview recipe "cooking/Beef Pho.md"');
  process.exit(1);
}

const { notes, others } = readVault(DEMO);
const vault: Vault = {
  base: `${pathToFileURL(DEMO)}/`,
  texts: [
    ...readdirSync(TYPES).map((f): [string, string] => [`_types/${f}`, readFileSync(join(TYPES, f), "utf8")]),
    ...notes,
  ],
  others: [...others],
};

// A mistake in the type or the note being worked on is the likeliest thing to go wrong: say it with its line.
const types = new Map(readdirSync(TYPES).map((f) => [f.replace(/\.md$/, ""), join(TYPES, f)]));
const wrong = wanted.flatMap((what) => {
  if (/^(journal|sidebar|inbox|home|category|other|ask|change)(:|$)/.test(what)) return [];
  const [named = ""] = what.split(":");
  const id = types.has(named) ? named : noteTypeOf(notes.get(what) ?? "");
  const file = id && types.get(id);
  if (!file) return [`"${what}" is not a type, nor the path of a note in ${DEMO} that has one`];
  const { type, problems } = parseTypeFile(id, readFileSync(file, "utf8"));
  const mine = type
    ? [...notes].filter(([path, text]) => path === what || (named === id && noteTypeOf(text) === id))
    : [];
  return [
    ...problems.map((p) => `${file}:${p.line}  ${p.message}`),
    ...mine.flatMap(([path, text]) => {
      const { problems } = parseNote(type as NonNullable<typeof type>, text, {
        fileName: path.replace(/^.*\/|\.md$/g, ""),
      });
      return problems.filter((p) => p.severity === "error").map((p) => `${path}:${p.line}  ${p.message}`);
    }),
  ];
});
if (wrong.length > 0) {
  console.error([...new Set(wrong)].join("\n"));
  process.exit(1);
}

// A folder of its own each time, so several can run at once.
const out = mkdtempSync(join(tmpdir(), "kibako-preview-"));
const [css] = await Promise.all([
  pluginCss(),
  build({
    entryPoints: [join(HERE, "page.tsx")],
    outfile: join(out, "page.js"),
    bundle: true,
    loader: { ".svg": "dataurl" },
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    alias: { obsidian: join(HERE, "obsidian.ts") },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "warning",
  }),
]);
writeFileSync(join(out, "page.css"), css);
writeFileSync(
  join(out, "index.html"),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="page.css"><style>body{margin:0}.theme-dark{color-scheme:dark}#pane{display:grid;min-height:100vh}.kibako-card,.kibako-row{content-visibility:visible!important}.callout{padding:12px;border-radius:4px;background:color-mix(in srgb,currentColor 6%,transparent)}.callout-title{font-weight:600}.is-collapsible>.callout-title::after{content:" ›"}.kibako .prose-note :is(td,th){padding:4px 8px;border:1px solid var(--table-border-color,currentColor)}</style><body><div id="pane" class="kibako-pane"></div><script src="page.js"></script>',
);

const browser = await chromium.launch({ channel: "chrome" });

async function take(what: string, look: { size: string; width: number; theme: "light" | "dark" }) {
  const page = await browser.newPage({
    viewport: { width: look.width, height: 800 },
    colorScheme: look.theme,
    // Or it is taken while something still comes in.
    reducedMotion: "reduce",
    deviceScaleFactor: 2,
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // A page that could not be drawn is only said here.
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  // The day the made-up notes are dated around.
  await page.clock.setFixedTime(new Date(2026, 11, 23, 16));
  await page.goto(pathToFileURL(join(out, "index.html")).href);
  await page.evaluate((name) => document.body.classList.add(`theme-${name}`), look.theme);
  await page.evaluate(([v, w]) => window.draw(v, w), [vault, what] as const);
  // Attached is enough: a chat's own heading can be for screen readers only.
  await page.locator("h1, h2").first().waitFor({ state: "attached", timeout: 5000 });
  // The list of chats opens a moment after the panel is drawn.
  if (/^ask:(past|none|off)$/.test(what)) await page.getByRole("heading", { name: "Chats" }).waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Those further down wait until they are scrolled to, which nobody does here.
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = "eager";
    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
  });
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wider > 0) errors.push(`${wider}px wider than the pane`);
  const file = join(
    out,
    `${what.replace(/^(?!ask:).*\/|\.md$/g, "").replace("/", "slash")}-${look.size}-${look.theme}.png`,
  );
  // Or what stays at the bottom of the pane covers the middle of the picture.
  await page.addStyleTag({ content: ".sticky{position:static!important}" });
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
  return { file, errors };
}

try {
  for (const what of wanted) {
    const looks = Object.entries(
      what.startsWith("sidebar") ? SIDEBAR : what.startsWith("ask") ? ASK : WIDTHS,
    ).flatMap(([size, width]) => (["light", "dark"] as const).map((theme) => ({ size, width, theme })));
    const taken = await Promise.all(looks.map((look) => take(what, look)));
    for (const { file, errors } of taken) {
      console.log(file);
      for (const error of errors) console.error(`  ${error}`);
      if (errors.length > 0) process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
