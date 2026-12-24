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
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { documentOf, generate } from "../scripts/generate.ts";
import { resizePhoto } from "../scripts/photos.ts";
import { addressOf, collectSite } from "../src/collect.ts";
import { Markdown } from "../src/markdown.tsx";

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

  it("copies only a photo the page shows, and never guesses between two of one name", () => {
    const type = `# T\n\n\`\`\`yaml\nname: Pies\nfolder: pies\nfields:\n  photo: image\n  receipt: image\n\`\`\`\n`;
    const pie = (photo: string) => ({
      "_types/pie.md": type,
      "pies/A.md": `---\nkibako: pie\npublish: true\nphoto: "[[${photo}]]"\nreceipt: "[[r.jpg]]"\ntitle: Apple\n---\n`,
    });
    const others = ["aaa/one.jpg", "pies/one.jpg", "aaa/two.jpg", "bbb/two.jpg", "r.jpg"];
    const near = collect(pie("one.jpg"), others);
    expect([...near.photos.values()]).toEqual(["pies/one.jpg"]);
    expect(JSON.stringify(near.pages)).toContain('"alt":"Apple"');
    expect(near.notes.join("\n")).toMatch(/no place for "receipt"/);
    const unsure = collect(pie("two.jpg"), others);
    expect(unsure.photos.size).toBe(0);
    expect(unsure.notes.join("\n")).toMatch(/2 photos are called "two.jpg"/);
  });

  it("the site's own note never shows its other properties, or comments in its title", () => {
    const { pages } = collect({
      ...NOTES,
      "_site.md":
        "\uFEFF---\ntitle: Mine %%HIDDEN-a%%\ndescription: See [[people/HIDDEN-b|her]]\nkey: HIDDEN-c\n---\nHi",
    });
    expect(pages[0]).toMatchObject({ title: "Mine", description: "See her", page: { intro: "Hi" } });
    expect(JSON.stringify(pages[0])).not.toContain("HIDDEN-");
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

describe("resizePhoto", () => {
  const sizes = async (bytes: Uint8Array) =>
    Promise.all(
      ((await resizePhoto(bytes)) ?? []).map(async (p) => {
        const { width, height } = await sharp(p.bytes).metadata();
        return [p.size, width, height];
      }),
    );
  const plain = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: "#884422" } });

  it("turns a phone's sideways photo upright, and never enlarges", async () => {
    const sideways = await plain(900, 600).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(await sizes(sideways)).toEqual([
      ["s", 480, 720],
      ["m", 600, 900],
      ["l", 600, 900],
    ]);
  });

  it("reads only photos, told by their first bytes", async () => {
    const drawing = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
    );
    expect(await resizePhoto(drawing)).toBeNull();
    expect(await resizePhoto(await plain(9, 9).gif().toBuffer())).toBeNull();
    expect(await resizePhoto(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBeNull();
    expect(await resizePhoto(await plain(9, 9).png().toBuffer())).toHaveLength(3);
  });
});

describe("prose", () => {
  const html = (value: string) => renderToStaticMarkup(createElement(Markdown, { value }));

  it("keeps links between notes, and drops HTML, pictures and links that do more than open a page", () => {
    expect(html("[pie](/k/pie/)")).toContain('<a href="/k/pie/">pie</a>');
    expect(html("[web](https://a.example)")).toContain('rel="noopener noreferrer nofollow"');
    for (const bad of ["[x](javascript:alert(1))", "[x](//evil.example)", "[x](data:text/html,1)"])
      expect(html(bad)).toBe('<div class="prose-note"><p><span>x</span></p></div>');
    expect(html("a <b onclick=x>b</b> ![a pie](https://a.example/p.jpg)")).not.toMatch(/<b|<img|onclick/);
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
    // Only this site's own files may run or load, and nothing can be sent anywhere.
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];
    expect(policy).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'",
    );
    // What a reader downloads: the views and React, without the checks (zod) or a markdown parser.
    const js = readFileSync(join(out, "assets/site.js"), "utf8");
    expect(js.length).toBeLessThan(400_000);
    expect(js).not.toMatch(/invalid_type|mdast/);
    expect(readFileSync(join(out, "assets/site.css")).length).toBeLessThan(100_000);

    const mine = join(dir, "mine");
    mkdirSync(mine);
    writeFileSync(join(mine, "thesis.txt"), "years of work");
    await expect(generate({ vault, out: mine, base: "/" })).rejects.toThrow(/not a Kibako site/);
    expect(existsSync(join(mine, "thesis.txt"))).toBe(true);
  });
});
