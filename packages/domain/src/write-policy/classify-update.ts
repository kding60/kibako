// "Auto-add, never auto-destroy" (ADR-8): classify an update as additive or destructive (spec 03 §3).
import { deepEqual, escapePointerToken, isPlainObject } from "../json.ts";

export interface UpdateClassification {
  additive: boolean;
  /** JSON Pointers whose value differs between prev and next. */
  changedPaths: string[];
  /** Subset of changedPaths that made the update non-additive. */
  destructivePaths: string[];
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (isPlainObject(value) && Object.keys(value).every((k) => value[k] === undefined))
  );
}

/** Every element of `prev` appears in `next` (deep-equal, respecting multiplicity). */
function isArrayPreserved(prev: unknown[], next: unknown[]): boolean {
  const used = new Array<boolean>(next.length).fill(false);
  return prev.every((item) => {
    const i = next.findIndex((candidate, j) => !used[j] && deepEqual(item, candidate));
    if (i === -1) return false;
    used[i] = true;
    return true;
  });
}

function walk(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
  at: string,
  out: UpdateClassification,
): void {
  for (const key of Object.keys(prev)) {
    const p = prev[key];
    const n = next[key];
    const path = `${at}/${escapePointerToken(key)}`;
    if (deepEqual(p, n)) continue;
    if (isEmpty(p)) {
      out.changedPaths.push(path);
    } else if (n === undefined) {
      out.changedPaths.push(path);
      out.destructivePaths.push(path);
    } else if (Array.isArray(p) && Array.isArray(n)) {
      out.changedPaths.push(path);
      if (!isArrayPreserved(p, n)) out.destructivePaths.push(path);
    } else if (isPlainObject(p) && isPlainObject(n)) {
      walk(p, n, path, out);
    } else {
      out.changedPaths.push(path);
      out.destructivePaths.push(path);
    }
  }
  for (const key of Object.keys(next)) {
    if (!Object.hasOwn(prev, key) && next[key] !== undefined) {
      out.changedPaths.push(`${at}/${escapePointerToken(key)}`);
    }
  }
}

/**
 * Definitive rule, per key k of prev (recursively):
 * empty prev[k] → additive; k removed → destructive; arrays → additive iff every prev element survives
 * (multiset); plain objects → recurse; otherwise additive iff deep-equal. Keys only in next are additive.
 */
export function classifyUpdate(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
): UpdateClassification {
  const out: UpdateClassification = { additive: true, changedPaths: [], destructivePaths: [] };
  walk(prev, next, "", out);
  out.additive = out.destructivePaths.length === 0;
  return out;
}
