// What reaches the public: only notes that ask for it, and only the parts meant for readers.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { documentOf, generate } from "../scripts/generate.ts";
import { addressOf, collectSite } from "../src/collect.ts";

const starters = resolve(fileURLToPath(import.meta.url), "../../../../packages/vault/types");
const starter = (id: string) =>
  [`_types/${id}.md`, readFileSync(join(starters, `${id}.md`), "utf8")] as const;

const NOTES: Record<string, string> = Object.fromEntries([
  starter("recipe"),
  starter("person"),
  starter("article"),
  [
    "cooking/Pad thai.md",
    `---
kibako: recipe
publish: true
bookmarked: true
cuisine: "[[HIDDEN-cuisine|thai]]"
photo: "[[pad.jpg]]"
---
%% HIDDEN-comment %%
A note about [[Soup]], [[people/HIDDEN-Ana|a friend]] and [[HIDDEN-plan]]'s idea.
## Ingredients
- 200 g noodles <!-- HIDDEN-html -->
## Method
1. Soak, then see [[Rice & peas]].
`,
  ],
  [
    "cooking/Rice & peas.md",
    "---\nkibako: recipe\npublish: true\n---\n## Ingredients\n- 1 cup rice\n## Method\n1. Boil.\n",
  ],
  ["cooking/Soup.md", "---\nkibako: recipe\n---\n## Ingredients\n- HIDDEN-water\n## Method\n1. Boil.\n"],
  ["people/HIDDEN-Ana.md", "---\nkibako: person\npublish: true\n---\n## Notes\nHIDDEN-fact\n"],
  ["HIDDEN-plan.md", "---\npublish: true\n---\nHIDDEN-plan\n"],
  ["_site.md", "---\ntitle: My kitchen\n---\nHello. %% HIDDEN-intro %%\n"],
]);
const collect = (notes: Record<string, string> = NOTES, others = ["attachments/pad.jpg"]) =>
  collectSite(
    { notes: new Map(Object.entries(notes)), others },
    { base: "/k/", built: "2026-12-23T00:00:00Z", photoId: () => "11111111-1111-4111-8111-111111111111" },
  );

describe("collectSite", () => {
  const site = collect();

  it("takes only typed notes that say publish, never a private type", () => {
    expect(site.published).toEqual(["cooking/Pad thai.md", "cooking/Rice & peas.md"]);
    expect(site.notes.join("\n")).toMatch(/HIDDEN-Ana\.md:\d+ .*private/);
    expect(site.notes.join("\n")).toMatch(/HIDDEN-plan\.md says publish, but it has no type/);
  });

  it("sends nothing else to the browser: no comments, unpublished names or paths, or own bookkeeping", () => {
    const sent = JSON.stringify(site.pages);
    expect(sent).not.toMatch(/HIDDEN-(comment|html|cuisine|Ana|fact|water|intro)/);
    expect(sent).not.toContain('bookmarked":true');
    expect(sent).toContain("a friend");
  });

  it("links to published notes only", () => {
    const sent = JSON.stringify(site.pages.find((p) => p.path === "/k/recipes/pad-thai/"));
    expect(sent).toContain("A note about Soup, a friend");
    expect(site.pages.map((p) => p.path)).toEqual([
      "/k/",
      "/k/recipes/",
      "/k/recipes/pad-thai/",
      "/k/recipes/rice-peas/",
    ]);
  });

  it("copies a photo of a published note, and says when one is missing or on the web", () => {
    expect([...site.photos.values()]).toEqual(["attachments/pad.jpg"]);
    expect(collect(NOTES, []).notes.join()).toMatch(/the photo "pad.jpg" is not in the vault/);
    const web = {
      ...NOTES,
      "cooking/Pad thai.md": (NOTES["cooking/Pad thai.md"] ?? "").replace(
        "[[pad.jpg]]",
        "https://x.example/a.jpg",
      ),
    };
    expect(collect(web).notes.join()).toMatch(/photo from the web is not copied/);
  });

  it("reads the title and first words from _site.md, and has defaults without it", () => {
    expect(site.pages[0]).toMatchObject({ title: "My kitchen", page: { kind: "home", intro: "Hello." } });
    const { "_site.md": _, ...rest } = NOTES;
    expect(collect(rest).pages[0]?.title).toBe("Notes");
  });

  it("gives two notes with one title two addresses", () => {
    const same = "---\nkibako: article\ntitle: Same\npublish: true\n---\n";
    const paths = collect({
      ...Object.fromEntries([starter("article")]),
      "a.md": same,
      "b.md": same,
    }).pages.map((p) => p.path);
    expect(paths.slice(-2)).toEqual(["/k/articles/same/", "/k/articles/same-2/"]);
    expect(addressOf("Crème brûlée / 麻婆豆腐")).toBe("crème-brûlée-麻婆豆腐");
    expect(addressOf("../..")).toBe("note");
  });
});

describe("documentOf", () => {
  it("keeps a note's text from ending the script or the title", () => {
    const [home] = collect({
      ...NOTES,
      "_site.md": "---\ntitle: </title><script>x\n---\n</script><script>alert(1)",
    }).pages;
    if (!home) throw new Error("no home page");
    const html = documentOf(home, "", "v");
    expect(html).not.toContain("<script>");
    expect(html.match(/<\/title>/g)).toHaveLength(1);
  });
});

describe("generate", () => {
  const dir = mkdtempSync(join(tmpdir(), "vault-site-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const vault = join(dir, "vault");

  it("writes a site with nothing hidden in any file, and only empties a folder it made", async () => {
    for (const [path, text] of Object.entries(NOTES)) {
      const file = join(vault, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    mkdirSync(join(vault, "attachments"));
    await sharp({ create: { width: 60, height: 40, channels: 3, background: "#884422" } })
      .withExif({ IFD0: { Copyright: "HIDDEN-exif" } })
      .jpeg()
      .toFile(join(vault, "attachments/pad.jpg"));
    const out = join(dir, "out");
    await generate({ vault, out, base: "/" });
    expect(existsSync(join(out, "recipes/pad-thai/index.html"))).toBe(true);
    const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    expect(files.filter((f) => f.name.endsWith(".webp"))).toHaveLength(3);
    for (const f of files) {
      const text = readFileSync(join(f.parentPath, f.name), "latin1");
      expect([f.name, /HIDDEN-(?!plan)/.exec(text)]).toEqual([f.name, null]);
    }
    const html = readFileSync(join(out, "recipes/pad-thai/index.html"), "utf8");
    expect(html).toContain("noodles");
    expect(html).not.toMatch(/<script>|<script (?!src=|type="application\/json")/);

    const mine = join(dir, "mine");
    mkdirSync(mine);
    writeFileSync(join(mine, "thesis.txt"), "years of work");
    await expect(generate({ vault, out: mine, base: "/" })).rejects.toThrow(/not a Kibako site/);
    expect(existsSync(join(mine, "thesis.txt"))).toBe(true);
  });
});
