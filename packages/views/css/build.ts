import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { scopeCss } from "./scope.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The palette, type roles and base styles, as written. */
export const STYLES = readFileSync(join(HERE, "views.css"), "utf8");

const font = (family: string, style: "normal" | "italic", weight: string, path: string, first = false) => ({
  family,
  style,
  weight,
  /** Its file's name. */
  name: path.split("/").at(-1) ?? path,
  file: join(HERE, "../node_modules/@fontsource-variable", path),
  /** Used at the top of every page. */
  first,
});

export type Font = ReturnType<typeof font>;

export const FONTS: readonly Font[] = [
  font(
    "Newsreader Variable",
    "normal",
    "200 800",
    "newsreader/files/newsreader-latin-opsz-normal.woff2",
    true,
  ),
  font("Newsreader Variable", "italic", "200 800", "newsreader/files/newsreader-latin-opsz-italic.woff2"),
  font(
    "Source Sans 3 Variable",
    "normal",
    "200 900",
    "source-sans-3/files/source-sans-3-latin-wght-normal.woff2",
    true,
  ),
];

/** The font inside the stylesheet: an Obsidian plugin is one sheet, with no files beside it. */
const inside = (f: Font) => `data:font/woff2;base64,${readFileSync(f.file).toString("base64")}`;

/** One stylesheet for the views and the classes used in the folder `source`, scoped, then `extra`. */
export async function buildCss(options: {
  source: string;
  extra: string;
  /** Where a font is, seen from the stylesheet; without it the fonts are inside. */
  font?: (font: Font) => string;
}): Promise<string> {
  const input = [
    '@import "tailwindcss" source(none);',
    ...[join(HERE, "../src"), options.source].map((path) => `@source "${path}";`),
    STYLES,
  ].join("\n");
  const { css } = await postcss([tailwind({ optimize: true })]).process(input, {
    from: join(HERE, "views.css"),
  });
  const faces = FONTS.map((f) => {
    const src = (options.font ?? inside)(f);
    return `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.weight};font-display:swap;src:url(${src}) format("woff2");}`;
  });
  return [...faces, scopeCss(css), options.extra].join("\n");
}
