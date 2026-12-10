import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

const SKIP = new Set(["node_modules", ".next", ".next-e2e", "dist", "coverage", ".data", "test-results"]);
export const SOURCE = /\.[cm]?[jt]sx?$/;

/**
 * Repo-relative POSIX paths of files under `dir` whose name matches `match`. Throws if `dir` does not
 * exist, so renaming a folder can't silently turn a check into a no-op. Symlinks are skipped.
 */
export function walk(dir: string, match: RegExp = SOURCE): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) throw new Error(`repo-checks: walked directory does not exist: ${dir}`);
  const out: string[] = [];
  for (const name of readdirSync(abs)) {
    if (SKIP.has(name)) continue;
    const full = join(abs, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) out.push(...walk(join(dir, name), match));
    else if (match.test(name)) out.push(relative(ROOT, full).split(sep).join("/"));
  }
  return out;
}

/** Tracked files (git ls-files), repo-relative. Untracked scratch and local worktrees are ignored. */
export function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
}

export function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function sourceFile(path: string, text = read(path)): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

/** Every module specifier a file imports (static, dynamic, re-exports, side-effect, `import x = require`). */
export function specifiersOf(path: string): string[] {
  return ts.preProcessFile(read(path), true, false).importedFiles.map((f) => f.fileName);
}

/** Bare module specifiers (packages, `node:` builtins, aliases such as `@/…`). */
export function importsOf(path: string): string[] {
  return specifiersOf(path).filter((s) => !s.startsWith("."));
}

/** Relative specifiers resolved to repo-relative POSIX paths (extension as written). */
export function relativeImportsOf(path: string): string[] {
  return specifiersOf(path)
    .filter((s) => s.startsWith("."))
    .map((s) => posix.normalize(posix.join(posix.dirname(path), s)));
}

/** `@scope/pkg/sub` → `@scope/pkg`; `pkg/sub` → `pkg`; `node:fs/promises` and `fs` builtins → `node:fs`. */
export function packageOf(spec: string): string {
  const bare = spec.startsWith("node:") ? spec.slice(5) : spec;
  const parts = bare.split("/");
  const name = bare.startsWith("@") ? `${parts[0]}/${parts[1]}` : (parts[0] ?? bare);
  return NODE_BUILTINS.has(name) ? `node:${name}` : name;
}

const NODE_BUILTINS = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "crypto",
  "dgram",
  "dns",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "net",
  "os",
  "path",
  "process",
  "stream",
  "timers",
  "tls",
  "url",
  "util",
  "worker_threads",
  "zlib",
]);

/**
 * Source text with every comment blanked out (newlines kept, so line numbers survive). Comments are
 * found from the parsed token stream, so `"image/*"`, URLs and regex literals are never mistaken for
 * comments.
 */
export function stripComments(src: string, path = "file.tsx"): string {
  const sf = sourceFile(path, src);
  const ranges = new Map<number, number>();
  const collect = (pos: number) => {
    for (const r of ts.getLeadingCommentRanges(src, pos) ?? []) ranges.set(r.pos, r.end);
    for (const r of ts.getTrailingCommentRanges(src, pos) ?? []) ranges.set(r.pos, r.end);
  };
  const visit = (node: ts.Node) => {
    collect(node.pos);
    collect(node.end);
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  let out = src;
  for (const [pos, end] of ranges) {
    out = out.slice(0, pos) + out.slice(pos, end).replace(/[^\n]/g, " ") + out.slice(end);
  }
  return out;
}

/** `read` + `stripComments`. */
export function code(path: string): string {
  return stripComments(read(path), path);
}

export { sourceFile };
