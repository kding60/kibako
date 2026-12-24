import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { scopeCss } from "./scope.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The palette, type roles and base styles, as written. */
export const STYLES = readFileSync(join(HERE, "views.css"), "utf8");

const FONTS = [
  ["Newsreader Variable", "normal", "200 800", "newsreader/files/newsreader-latin-opsz-normal.woff2"],
  ["Newsreader Variable", "italic", "200 800", "newsreader/files/newsreader-latin-opsz-italic.woff2"],
  [
    "Source Sans 3 Variable",
    "normal",
    "200 900",
    "source-sans-3/files/source-sans-3-latin-wght-normal.woff2",
  ],
] as const;

/** The fonts inside the stylesheet: an Obsidian plugin is one sheet, with no files beside it. */
function fontFaces(): string[] {
  return FONTS.map(([family, style, weight, file]) => {
    const data = readFileSync(join(HERE, "../node_modules/@fontsource-variable", file)).toString("base64");
    return `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format("woff2");}`;
  });
}

/** One stylesheet for the views and the classes used in the folder `source`, scoped, then `extra`. */
export async function buildCss(options: { source: string; extra: string }): Promise<string> {
  const input = [
    '@import "tailwindcss" source(none);',
    ...[join(HERE, "../src"), options.source].map((path) => `@source "${path}";`),
    STYLES,
  ].join("\n");
  const { css } = await postcss([tailwind({ optimize: true })]).process(input, {
    from: join(HERE, "views.css"),
  });
  return [...fontFaces(), scopeCss(css), options.extra].join("\n");
}
