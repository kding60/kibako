// Which ordinary notes the Kibako views list, and in what order. No Obsidian here.
import { folderKey, INBOX } from "@core/vault";

interface Listed {
  path: string;
  stat: { mtime: number };
}

export interface Folder<T> {
  /** "" for notes that are not in a folder. */
  path: string;
  files: T[];
}

/** What the sidebar lists: the vault's own folders with how many notes are anywhere inside, then loose notes. */
export function topLevel<T extends { path: string }>(
  files: readonly T[],
): { folders: { name: string; count: number }[]; loose: T[] } {
  const counts = new Map<string, number>();
  const loose: T[] = [];
  for (const file of files) {
    const name = topFolder(file.path);
    if (name === null) loose.push(file);
    else counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return {
    folders: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => compare(a.name, b.name)),
    loose: loose.sort((a, b) => compare(a.path, b.path)),
  };
}

/** "projects/garden/Plan.md" → "projects"; null for a note that is not in a folder. */
export const topFolder = (path: string): string | null =>
  path.includes("/") ? (path.split("/")[0] ?? null) : null;

/** Folders the person named, after one in the vault got another name or place; the same array when none is it. */
export function foldersMoved(folders: string[], from: string, to: string): string[] {
  const old = folderKey(from);
  const isIn = (folder: string) => `${folderKey(folder)}/`.startsWith(`${old}/`);
  const trimmed = (folder: string) => folder.trim().replace(/^\/+|\/+$/g, "");
  return folders.some(isIn)
    ? folders.map((folder) => (isIn(folder) ? to + trimmed(folder).slice(from.length) : folder))
    : folders;
}

/** A folder at the top of the vault for what has no place yet: it has a page of its own beside the Journal. */
export const isInbox = (folder: string): boolean => folderKey(folder) === INBOX;

/** Folders A to Z, loose notes first; in each, what changed last comes first. */
export function byFolder<T extends Listed>(files: readonly T[]): Folder<T>[] {
  const folders = new Map<string, T[]>();
  for (const file of files) {
    const path = file.path.slice(0, Math.max(file.path.lastIndexOf("/"), 0));
    const inside = folders.get(path);
    if (inside) inside.push(file);
    else folders.set(path, [file]);
  }
  return [...folders]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([path, inside]) => ({ path, files: inside.sort((a, b) => b.stat.mtime - a.stat.mtime) }));
}
