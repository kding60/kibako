// Reading a vault folder, for what runs on a computer: the checker, the local server and the site.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { VaultSnapshot } from "../src/index.ts";

/** Vault paths of every file, without hidden folders and node_modules. Links are not followed. */
export function filesOf(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return filesOf(root, path);
    return entry.isFile() ? [path] : [];
  });
}

/** The text, or null when the file is not UTF-8: writing such a note back would spoil its letters. */
export function textOf(file: string): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

export function readVault(root: string): VaultSnapshot {
  const all = filesOf(root);
  const notes = new Map<string, string>();
  for (const path of all) {
    const text = path.endsWith(".md") ? textOf(join(root, path)) : null;
    if (text !== null) notes.set(path, text);
  }
  return { notes, others: all.filter((p) => !p.endsWith(".md")) };
}
