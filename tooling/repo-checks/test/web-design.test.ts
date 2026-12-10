// Visual rules that a grep can decide (formerly prose in DESIGN.md, retired 2026-12-09; judgment calls are in CLAUDE.md).
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { code, importsOf, packageOf, ROOT, read, walk } from "../src/files.ts";

const WEB = "apps/web";
const ui = (f: string) => f.startsWith(`${WEB}/components/ui/`);
const appCode = [...walk(`${WEB}/app`), ...walk(`${WEB}/components`)].filter((f) => !ui(f));
const grepFiles = (files: string[], re: RegExp, allow: RegExp[] = []) =>
  files.filter((f) => !allow.some((a) => a.test(f))).filter((f) => re.test(code(f)));

describe("colour comes from design tokens (globals.css)", () => {
  const LITERAL_ALLOWED = [
    /app\/manifest\.ts$/,
    /app\/layout\.tsx$/, // <meta name="theme-color">
    /lib\/mcp\/card-app\.ts$/, // standalone MCP Apps card HTML, no access to globals.css
    /lib\/media\/client\.ts$/, // canvas fill
  ];
  const code = [...appCode, ...walk(`${WEB}/lib`)];

  it("no hex/rgb/hsl/oklch literals outside globals.css", () => {
    expect(
      grepFiles(code, /#[0-9a-fA-F]{3,8}\b(?![\w-])|\brgba?\(|\bhsla?\(|\boklch\(/, LITERAL_ALLOWED),
    ).toEqual([]);
  });

  it("no Tailwind palette colours or arbitrary colour values", () => {
    const palette =
      /\b(bg|text|border|ring|fill|stroke|from|to|via)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b|\b(bg|text|border)-(white|black)\b|-\[#/;
    expect(grepFiles(appCode, palette)).toEqual([]);
  });
});

describe("banned visual patterns", () => {
  it.each([
    ["transition-all (name the property)", /\btransition-all\b/],
    ["backdrop-blur / glass", /\bbackdrop-blur/],
    ["gradients", /\bbg-(gradient|linear|radial)-/],
    ["spinners (pending is shown with `busy`/skeletons)", /\banimate-spin\b/],
    ["tracked caps / eyebrows", /(?<!first-letter:)\buppercase\b|\btracking-(wide|wider|widest)\b/],
    ["arrow glyph appended to link text", / →\s*[<"'`]/],
  ])("%s", (_label, re) => {
    expect(grepFiles(appCode, re)).toEqual([]);
  });

  it("pending buttons use the Button `busy` prop, not `disabled={pending}`", () => {
    expect(
      grepFiles(
        appCode,
        /(?<![\w-])disabled=\{\s*[^}]*\b(pending|isPending|busy|saving|isSaving|submitting|loading|isLoading)\b/,
      ),
    ).toEqual([]);
  });
});

describe("no client scripts for per-viewer state (theme, time zone come from cookies)", () => {
  it("no inline <script>, next/script, next-themes, next/image or font CDNs", () => {
    const re =
      /<script\b|["']next\/script["']|["']next-themes["']|["']next\/image["']|fonts\.(googleapis|gstatic)\.com/;
    expect(grepFiles([...appCode, ...walk(`${WEB}/lib`)], re, [/lib\/mcp\/card-app\.ts$/])).toEqual([]);
    const pkg = JSON.parse(read(`${WEB}/package.json`)) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).not.toContain("next-themes");
  });
});

describe("the declarative renderer is pack-agnostic", () => {
  it("components/views and lib/view-utils never name a specific pack or its fields", () => {
    const files = [...walk(`${WEB}/components/views`), ...walk(`${WEB}/lib/view-utils`)];
    const re = /["'`](relationships|recipes|cuisine|touchpoints|follow_ups|birthday)["'`]/;
    expect(grepFiles(files, re, [/lib\/view-utils\/schema-form\.ts$/])).toEqual([]);
  });
  it("components/views and lib/view-utils never import @core/packs (packs reach the renderer as ViewConfig data)", () => {
    const files = [...walk(`${WEB}/components/views`), ...walk(`${WEB}/lib/view-utils`)];
    expect(files.filter((f) => importsOf(f).some((s) => packageOf(s) === "@core/packs"))).toEqual([]);
  });
});

describe("apps/web runtime config", () => {
  it("process.env is read only in lib/server/env.ts (plus next.config / test / e2e / scripts)", () => {
    const files = walk(WEB).filter((f) => !/\/(test|e2e|scripts)\//.test(f));
    const allowed = [
      /lib\/server\/env\.ts$/,
      /next\.config\.ts$/,
      /playwright\.config\.ts$/,
      /vitest\.config\.ts$/,
    ];
    expect(grepFiles(files, /\bprocess\.env\b/, allowed)).toEqual([]);
  });
});

describe("dashboard pages", () => {
  const pages = walk(`${WEB}/app/(app)`, /^page\.tsx$/);
  it("every page sets its own <title> (metadata or generateMetadata)", () => {
    expect(
      pages.filter((p) => !/export (const metadata|(async )?function generateMetadata)/.test(read(p))),
    ).toEqual([]);
  });
  it('every page and the (app) layout opt into dynamic rendering (export const dynamic = "force-dynamic")', () => {
    const files = [...pages, `${WEB}/app/(app)/layout.tsx`];
    expect(files.filter((p) => !/export const dynamic = "force-dynamic"/.test(read(p)))).toEqual([]);
  });
});

describe("components/ui", () => {
  it("contains no unused scaffold primitives (delete instead of keeping unused shadcn files)", () => {
    const code = walk(WEB).filter((f) => !ui(f));
    const sources = code.map(read).join("\n");
    const uiSources = walk(`${WEB}/components/ui`);
    const used = (name: string) =>
      sources.includes(`components/ui/${name}"`) ||
      uiSources.some((f) => !f.endsWith(`/${name}.tsx`) && read(f).includes(`./${name}"`));
    const unused = uiSources.map((f) => basename(f).replace(/\.tsx?$/, "")).filter((n) => !used(n));
    expect(unused).toEqual([]);
    expect(existsSync(join(ROOT, WEB, "components/ui"))).toBe(true);
  });
});
