import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

const SKIP = new Set(["node_modules", ".next", ".next-e2e", "dist", "coverage", ".data", "test-results"]);

/** Repo-relative POSIX paths of files under `dir` whose name matches `match`. */
export function walk(dir: string, match: RegExp = /\.(ts|tsx)$/): string[] {
  const out: string[] = [];
  const abs = join(ROOT, dir);
  let entries: string[];
  try {
    entries = readdirSync(abs);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (SKIP.has(name)) continue;
    const full = join(abs, name);
    if (statSync(full).isDirectory()) out.push(...walk(join(dir, name), match));
    else if (match.test(name)) out.push(relative(ROOT, full).split(sep).join("/"));
  }
  return out;
}

export function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

/** Bare module specifiers a file imports (static, dynamic, re-exports, side-effect imports). */
export function importsOf(path: string): string[] {
  const info = ts.preProcessFile(read(path), true, false);
  return info.importedFiles.map((f) => f.fileName).filter((s) => !s.startsWith("."));
}

/** `@scope/pkg/sub` → `@scope/pkg`; `pkg/sub` → `pkg`; `node:fs/promises` → `node:`. */
export function packageOf(spec: string): string {
  if (spec.startsWith("node:")) return "node:";
  const parts = spec.split("/");
  return spec.startsWith("@") ? `${parts[0]}/${parts[1]}` : (parts[0] ?? spec);
}

/** Source text with comments removed (keeps line structure roughly; good enough for pattern checks). */
export function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}
