// The checker assistants run after writing notes. Bundled into one file (check.mjs) that is installed
// beside the skill, so a vault needs Node and nothing else.
//   node check.mjs                    every Kibako note and type file in the vault
//   node check.mjs "cooking/Pie.md"   only these (paths from the vault or the current folder)
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  imageFinder,
  noteTypeOf,
  type Problem,
  parseNote,
  parseTypeFile,
  TYPES_FOLDER,
  typeIdAt,
  type VaultType,
} from "../src/index.ts";
import { filesOf, textOf } from "./disk.ts";

export interface Report {
  lines: string[];
  errors: number;
}

const posix = (path: string) => path.split(sep).join("/");
const list = (names: Iterable<string>) => [...names].sort().join(", ") || "none yet";

export function checkVault(vault: string, only: readonly string[] = [], cwd = vault): Report {
  const all = filesOf(vault);
  const read = (path: string) => textOf(join(vault, path));
  const lines: string[] = [];
  let errors = 0;
  const say = (path: string, problems: readonly Problem[]) => {
    for (const p of problems) {
      if (p.severity === "error") errors += 1;
      lines.push(`${path}:${p.line}  ${p.severity === "warning" ? "warning: " : ""}${p.message}`);
    }
  };
  const fail = (path: string, message: string) => say(path, [{ line: 1, message, severity: "error" }]);

  // ---- Which files ----
  const wanted = new Set<string>();
  for (const arg of only) {
    const candidates = isAbsolute(arg) ? [arg] : [join(vault, arg), resolve(cwd, arg)];
    const found = candidates.find((c) => existsSync(c) && statSync(c).isFile());
    // The name as the disk spells it: a Mac also answers to "pie.md" for Pie.md.
    const path = found && posix(relative(realpathSync.native(vault), realpathSync.native(found)));
    if (!path || !all.includes(path)) fail(arg, "There is no such file in the vault");
    else wanted.add(path);
  }
  const include = (path: string) => only.length === 0 || wanted.has(path);

  // ---- Types ----
  const types = new Map<string, VaultType>();
  const broken = new Set<string>();
  for (const path of all) {
    const id = typeIdAt(path);
    if (id === null) continue;
    const { type, problems } = parseTypeFile(id, read(path) ?? "");
    if (type) types.set(id, type);
    else broken.add(id);
    if (include(path)) say(path, problems);
  }

  // ---- Notes ----
  const find = imageFinder(all.filter((p) => !p.endsWith(".md")));
  let checked = 0;
  const byTitle = new Map<string, string[]>();
  for (const path of all) {
    if (!path.endsWith(".md") || path.startsWith(`${TYPES_FOLDER}/`)) continue;
    const text = read(path);
    if (text === null) {
      if (include(path)) fail(path, "Is not saved as UTF-8, so its letters can't be read. Save it as UTF-8");
      continue;
    }
    const id = noteTypeOf(text);
    if (id === null) {
      if (wanted.has(path))
        fail(
          path,
          `Not a Kibako note: add "kibako: <type>" to its properties (types: ${list(types.keys())})`,
        );
      continue;
    }
    const type = types.get(id);
    if (!type) {
      if (!include(path)) continue;
      checked += 1;
      fail(
        path,
        broken.has(id)
          ? `Fix ${TYPES_FOLDER}/${id}.md first`
          : `There is no type "${id}" (types: ${list(types.keys())})`,
      );
      continue;
    }
    const note = parseNote(type, text, {
      fileName: basename(path, ".md"),
      resolveImage: (target) =>
        /^https?:\/\//i.test(target) || find(target, path).length > 0 ? { src: target } : null,
    });
    const key = `${id}\n${note.title.trim().toLowerCase()}`;
    byTitle.set(key, [...(byTitle.get(key) ?? []), path]);
    if (!include(path)) continue;
    checked += 1;
    say(path, note.problems);
  }
  for (const paths of byTitle.values()) {
    const [first, ...rest] = paths;
    if (first === undefined || rest.length === 0 || !paths.some(include)) continue;
    say(first, [{ line: 1, message: `Has the same title as ${rest.join(", ")}`, severity: "warning" }]);
  }

  const notes = `${checked} ${checked === 1 ? "note" : "notes"}`;
  lines.push(
    errors === 0
      ? `OK: ${notes} checked. Types: ${list(types.keys())}`
      : `${errors} ${errors === 1 ? "problem" : "problems"} to fix (${notes} checked)`,
  );
  return { lines, errors };
}

/** The nearest folder at or above `from` that Obsidian has opened as a vault. */
export function findVault(from: string): string | null {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".obsidian"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(self)) {
  const vault = findVault(dirname(self)) ?? findVault(process.cwd());
  if (vault === null) {
    console.error("No Obsidian vault here. Run this from inside one.");
    process.exitCode = 2;
  } else {
    const { lines, errors } = checkVault(vault, process.argv.slice(2), process.cwd());
    console.log(lines.join("\n"));
    if (errors > 0) process.exitCode = 1;
  }
}
