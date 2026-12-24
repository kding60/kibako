// Visual rules that a grep can decide. Judgment calls are in DESIGN.md.
import { describe, expect, it } from "vitest";
import { code, read, walk } from "../src/files.ts";

const TSX = /\.tsx?$/;
const views = walk("packages/views/src", TSX);
const drawn = [...views, ...walk("apps/obsidian/src", TSX), ...walk("apps/vault-site/src", TSX)];
const sheets = [...walk("packages/views/css", /\.css$/), ...walk("apps/obsidian/src", /\.css$/)];
const grep = (files: string[], re: RegExp) => files.filter((f) => re.test(code(f)));

describe("colour comes from the tokens in views.css", () => {
  const LITERAL = /#[0-9a-fA-F]{3,8}\b(?![\w-])|\brgba?\(|\bhsla?\(|\boklch\(/;

  it("no colour literals in code", () => {
    expect(grep(drawn, LITERAL)).toEqual([]);
  });

  it("no colour literals in the plugin's own sheet", () => {
    const css = read("apps/obsidian/src/styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(new RegExp(LITERAL, "g")) ?? []).toEqual([]);
  });

  it("every colour a class names is a token (a class without one draws nothing, silently)", () => {
    const tokens = new Set(
      [...read("packages/views/css/views.css").matchAll(/--color-([a-z-]+):/g)].map((m) => m[1]),
    );
    const notColours =
      /^(xs|sm|base|lg|left|right|center|balance|pretty|none|transparent|current|inset|dashed|[lrtbxy])$/;
    const used = drawn.flatMap((f) =>
      [
        ...code(f).matchAll(
          /(?<=["'\s`:])(?:bg|text|border|ring|fill|stroke|outline)-([a-z][a-z-]*)(?=["'\s`/])/g,
        ),
      ].map((m) => ({ file: f, name: m[1] ?? "" })),
    );
    expect(used.length).toBeGreaterThan(100);
    expect(used.filter(({ name }) => !tokens.has(name) && !notColours.test(name))).toEqual([]);
  });

  it("no Tailwind palette colours or arbitrary colour values", () => {
    const palette =
      /\b(bg|text|border|ring|fill|stroke|from|to|via)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b|\b(bg|text|border)-(white|black)\b|-\[#/;
    expect(grep(drawn, palette)).toEqual([]);
  });
});

describe("banned visual patterns", () => {
  it.each([
    ["transition-all (name the property)", /\btransition-all\b/],
    ["backdrop-blur / glass", /\bbackdrop-blur/],
    ["gradients", /\bbg-(gradient|linear|radial)-/],
    ["spinners", /\banimate-spin\b/],
    ["tracked caps / eyebrows", /(?<!first-letter:)\buppercase\b|\btracking-(wide|wider|widest)\b/],
    ["arrow glyph appended to link text", / →\s*[<"'`]/],
    ["font or script CDNs", /fonts\.(googleapis|gstatic)\.com|<script\b/],
  ])("%s", (_label, re) => {
    expect(grep(drawn, re)).toEqual([]);
  });

  it("the sheets name what they animate and load nothing from elsewhere", () => {
    expect(sheets.filter((f) => /transition:\s*all\b|url\(\s*["']?https?:/.test(read(f)))).toEqual([]);
  });
});

describe("the views know no particular type", () => {
  it("never name a type or one of its fields", () => {
    const re =
      /["'`.](recipes?|person|people|articles?|shelf|memory|cuisine|birthday|ingredients|conversations)["'`]/;
    expect(grep(views, re)).toEqual([]);
  });

  it("nothing else decides by a type's name either", () => {
    const names = walk("packages/vault/types", /\.md$/).map((f) => f.replace(/^.*\/|\.md$/g, ""));
    expect(names.length).toBeGreaterThan(3);
    const re = new RegExp(`(?:[!=]==?|\\bcase)\\s*["'\`](?:${names.join("|")})["'\`]`);
    const rest = ["packages/vault/src", "packages/vault/cli", "apps/obsidian/src", "apps/vault-server/src"];
    expect(
      grep(
        [...rest, "apps/vault-site/src"].flatMap((d) => walk(d)),
        re,
      ),
    ).toEqual([]);
  });
});
