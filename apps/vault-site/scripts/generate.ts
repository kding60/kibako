// pnpm vault:site <vault> [--out <folder>] [--base /path/] [--serve]
// Writes the notes that say `publish: true` as a site of plain files, for any static host.
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readVault } from "@core/vault/disk";
import { buildCss, FONTS } from "@core/views/css";
import { type BuildOptions, build } from "esbuild";
import { collectSite, type Site } from "../src/collect.ts";
import type { SitePage } from "../src/model.ts";
import { resizePhoto } from "./photos.ts";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Marks a folder this command made, so it never empties one it didn't. */
const MARKER = ".kibako-site";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function documentOf(entry: Site["pages"][number], body: string, version: string): string {
  const { base } = entry.page;
  const asset = (name: string) => escapeHtml(`${base}assets/${name}?v=${version}`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(entry.title)}</title>
${entry.description ? `<meta name="description" content="${escapeHtml(entry.description)}">\n` : ""}<script src="${asset("theme.js")}"></script>
${FONTS.filter((f) => f.first)
  .map(
    (f) =>
      `<link rel="preload" as="font" type="font/woff2" crossorigin href="${escapeHtml(`${base}assets/${f.name}`)}">\n`,
  )
  .join("")}<link rel="stylesheet" href="${asset("site.css")}">
</head>
<body>
<div id="root">${body}</div>
<script type="application/json" id="page">${JSON.stringify(entry.page).replaceAll("<", "\\u003c")}</script>
<script src="${asset("site.js")}" defer></script>
</body>
</html>
`;
}

async function bundle(assets: string): Promise<(page: SitePage) => Promise<string>> {
  const shared: BuildOptions = {
    bundle: true,
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "warning",
  };
  const work = mkdtempSync(join(tmpdir(), "kibako-site-"));
  try {
    const [, , css] = await Promise.all([
      build({
        ...shared,
        entryPoints: [join(APP, "src/client.tsx")],
        outfile: join(assets, "site.js"),
        platform: "browser",
        target: "es2022",
      }),
      build({
        ...shared,
        entryPoints: [join(APP, "src/server.tsx")],
        outfile: join(work, "server.mjs"),
        platform: "node",
        format: "esm",
        target: "node22",
        banner: { js: 'import{createRequire as __cr}from"node:module";const require=__cr(import.meta.url);' },
      }),
      buildCss({
        source: join(APP, "src"),
        // Files of their own, so that the words are on screen before the fonts have come.
        font: (f) => f.name,
        extra: ".kibako{container:kibako/inline-size;min-height:100vh}body{margin:0}",
      }),
    ]);
    writeFileSync(join(assets, "site.css"), css);
    for (const f of FONTS) cpSync(f.file, join(assets, f.name));
    writeFileSync(join(assets, "theme.js"), readFileSync(join(APP, "src/theme.js")));
    const server = (await import(pathToFileURL(join(work, "server.mjs")).href)) as {
      render: (page: SitePage) => Promise<string>;
    };
    return server.render;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export interface Generated {
  published: string[];
  notes: string[];
}

export async function generate(options: { vault: string; out: string; base: string }): Promise<Generated> {
  const { vault, out } = options;
  if (existsSync(out)) {
    if (readdirSync(out).length > 0 && !existsSync(join(out, MARKER)))
      throw new Error(`${out} already has files in it that are not a Kibako site. Choose another folder.`);
    rmSync(out, { recursive: true });
  }
  const site = collectSite(readVault(vault), {
    base: options.base,
    built: new Date().toISOString(),
    photoId: (path) =>
      createHash("sha256")
        .update(readFileSync(join(vault, path)))
        .digest("hex")
        .slice(0, 16),
  });
  mkdirSync(join(out, "assets"), { recursive: true });
  mkdirSync(join(out, "media"));
  writeFileSync(join(out, MARKER), "Made by pnpm vault:site. The whole folder is replaced on each run.\n");
  const render = await bundle(join(out, "assets"));

  for (const [id, path] of site.photos) {
    const sizes = await resizePhoto(readFileSync(join(vault, path)));
    if (!sizes)
      throw new Error(`${path} can't be read as a JPEG, PNG or WebP photo. Convert it and try again.`);
    for (const { size, bytes } of sizes) writeFileSync(join(out, "media", `${id}-${size}.webp`), bytes);
  }

  const version = createHash("sha256")
    .update(readFileSync(join(out, "assets/site.js")))
    .update(readFileSync(join(out, "assets/site.css")))
    .digest("hex")
    .slice(0, 10);
  for (const entry of site.pages) {
    const folder = join(out, ...entry.path.slice(options.base.length).split("/").filter(Boolean));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.html"), documentOf(entry, await render(entry.page), version));
  }
  return { published: site.published, notes: site.notes };
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** A look at the result on this computer only. */
function serve(out: string, base: string): void {
  const server = createServer((req, res) => {
    let path = "";
    try {
      path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    } catch {
      // Not an address: answered as not found below.
    }
    const wanted = resolve(out, `.${sep}${path.startsWith(base) ? path.slice(base.length) : "missing"}`);
    const file = path.endsWith("/") ? join(wanted, "index.html") : wanted;
    if ((file !== out && !file.startsWith(out + sep)) || !existsSync(file) || extname(file) === "") {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  server.listen(4321, "127.0.0.1", () =>
    console.log(`Preview: http://127.0.0.1:4321${base}  (Ctrl+C to stop)`),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = process.env.INIT_CWD ?? process.cwd();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: "string" }, base: { type: "string", default: "/" }, serve: { type: "boolean" } },
  });
  const vault = positionals[0] ? resolve(from, positionals[0]) : null;
  if (!vault || !existsSync(join(vault, ".obsidian"))) {
    console.error("Usage: pnpm vault:site <vault> [--out <folder>] [--base /path/] [--serve]");
    process.exit(1);
  }
  const out = resolve(from, values.out ?? "kibako-site");
  const base = `/${values.base.replace(/^\/+|\/+$/g, "")}/`.replace("//", "/");
  const { published, notes } = await generate({ vault, out, base });
  console.log(
    published.length === 0 ? 'No note says "publish: true" yet, so the site is empty.' : "On the site:",
  );
  for (const path of published) console.log(`  ${path}`);
  for (const note of notes) console.log(`Note: ${note}`);
  console.log(`Written to ${out}`);
  if (values.serve) serve(out, base);
}
