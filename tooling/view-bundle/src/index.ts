import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/postcss";
import type { Plugin } from "esbuild";
import postcss from "postcss";
import { scopeCss } from "./css.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The web app's folder: `@/…` in the shared views. */
export const WEB = join(HERE, "../../../apps/web");

/** Modules of the web app that need Next.js or its server, by how the shared views import them. */
const COMMON: Record<string, string> = {
  "next/dynamic": "next-dynamic.tsx",
  "next/link": "next-link.tsx",
  "@/components/app/demo": "demo.ts",
  "./link-preview-controls": "link-preview-controls.tsx",
  "./blocks/link-preview-controls": "link-preview-controls.tsx",
};

/** What each place draws its own way, as absolute paths. */
export interface HostShims {
  toasts: string;
  mediaUrls: string;
  markdown: string;
}

export function sharedViews(host: HostShims): Plugin {
  const shims: Record<string, string> = {
    ...Object.fromEntries(Object.entries(COMMON).map(([from, file]) => [from, join(HERE, "shims", file)])),
    sonner: host.toasts,
    "@/lib/media/urls": host.mediaUrls,
    "./markdown": host.markdown,
    "../fields/markdown": host.markdown,
  };
  return {
    name: "shared-views",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        // `./markdown` is a field in fields/ and a block in blocks/: only the field is replaced.
        if (args.path === "./markdown" && !args.importer.endsWith("fields/field-renderer.tsx")) return;
        const shim = args.importer.startsWith(WEB) ? shims[args.path] : undefined;
        return shim ? { path: shim } : undefined;
      });
      b.onLoad({ filter: /node_modules\/\.pnpm\/next@/ }, (args) => ({
        errors: [{ text: `Next.js reached the bundle: ${args.path}` }],
      }));
    },
  };
}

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

/** The fonts inside the stylesheet, so it is one file. */
function fontFaces(): string[] {
  return FONTS.map(([family, style, weight, file]) => {
    const data = readFileSync(join(HERE, "../node_modules/@fontsource-variable", file)).toString("base64");
    return `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format("woff2");}`;
  });
}

/** The web app's stylesheet for the shared views and the classes in `sources`, scoped, then `extra`. */
export async function buildCss(options: { sources: string[]; extra: string }): Promise<string> {
  const web = readFileSync(join(WEB, "app/globals.css"), "utf8");
  // Same tokens and roles as the web app; only its imports and its way of choosing dark mode differ.
  const start = web.indexOf("@custom-variant dark {");
  const end = web.indexOf("\n}\n", start) + 3;
  if (start < 0 || end < 3)
    throw new Error("globals.css: the dark variant is not where the build expects it");
  const source = [
    '@import "tailwindcss" source(none);',
    ...[join(WEB, "components/views"), join(WEB, "lib/view-utils"), ...options.sources].map(
      (path) => `@source "${path}";`,
    ),
    "@custom-variant dark (&:where(.theme-dark, .theme-dark *));",
    web.slice(end),
  ].join("\n");
  const { css } = await postcss([tailwind({ optimize: true })]).process(source, {
    from: join(HERE, "views.css"),
  });
  return [...fontFaces(), scopeCss(css), options.extra].join("\n");
}
