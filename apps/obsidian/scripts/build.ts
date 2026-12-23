// Builds dist/: the plugin (main.js, styles.css, manifest.json) and what assistants use (skill, checker,
// local server, types).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCss, sharedViews, WEB } from "@tooling/view-bundle";
import { build } from "esbuild";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const VAULT = join(APP, "../../packages/vault");
const SERVER = join(APP, "../vault-server");
export const DIST = join(APP, "dist");

/** Obsidian's own sidebar sits outside the scoped sheet, so the few colours it needs are named again. */
function railTokens(): string {
  const web = readFileSync(join(WEB, "app/globals.css"), "utf8");
  const token = (name: string) => {
    const value = new RegExp(`^\\s*--${name}:\\s*(light-dark\\(.+\\));$`, "m").exec(web)?.[1];
    if (!value) throw new Error(`globals.css: --${name} is not where the build expects it`);
    return value;
  };
  const names = {
    "rail-surface": "sidebar",
    "rail-line": "sidebar-border",
    paper: "background",
    ink: "foreground",
  };
  const colours = Object.entries(names).map(([ours, theirs]) => `--kibako-${ours}:${token(theirs)}`);
  return `body{${colours.join(";")}}`;
}

export async function buildAll(): Promise<void> {
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(join(DIST, "plugin"), { recursive: true });
  mkdirSync(join(DIST, "skill"), { recursive: true });
  await Promise.all([
    build({
      entryPoints: [join(APP, "src/main.ts")],
      outfile: join(DIST, "plugin/main.js"),
      bundle: true,
      format: "cjs",
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      minify: true,
      external: ["obsidian", "electron", "@codemirror/*"],
      alias: { "@": WEB },
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [
        sharedViews({
          toasts: join(APP, "src/shims/sonner.ts"),
          mediaUrls: join(APP, "src/shims/media-urls.ts"),
          markdown: join(APP, "src/shims/markdown.tsx"),
        }),
      ],
      logLevel: "warning",
    }),
    ...[
      [join(VAULT, "cli/check.ts"), "skill/check.mjs"],
      [join(SERVER, "src/local.ts"), "skill/mcp.mjs"],
    ].map(([entry = "", out = ""]) =>
      build({
        entryPoints: [entry],
        outfile: join(DIST, out),
        bundle: true,
        format: "esm",
        platform: "node",
        target: "node20",
        minify: true,
        // yaml is CommonJS inside and asks for `process`.
        banner: { js: 'import{createRequire as __cr}from"node:module";const require=__cr(import.meta.url);' },
        logLevel: "warning",
      }),
    ),
    buildCss({
      sources: [
        join(APP, "src"),
        // The web app's page pieces that Home and the sidebar use.
        ...["brand-mark", "empty-state", "page-header", "relative-time", "spot-illustration"].map((name) =>
          join(WEB, `components/app/${name}.tsx`),
        ),
        join(WEB, "components/ui/button.tsx"),
      ],
      extra: `${railTokens()}\n${readFileSync(join(APP, "src/styles.css"), "utf8")}`,
    }).then((css) => writeFileSync(join(DIST, "plugin/styles.css"), css)),
  ]);
  cpSync(join(APP, "manifest.json"), join(DIST, "plugin/manifest.json"));
  cpSync(join(VAULT, "skill/SKILL.md"), join(DIST, "skill/SKILL.md"));
  cpSync(join(VAULT, "types"), join(DIST, "types"), { recursive: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildAll();
