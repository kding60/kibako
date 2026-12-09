// JSON Merge Patch (RFC 7386) with a prototype-pollution guard. Never mutates its inputs and never
// shares mutable structure with them: the result is a fresh deep copy.
import { UnsafeKeyError } from "../errors.ts";
import { deepEqual, escapePointerToken, isPlainObject, isUnsafeKey } from "../json.ts";

function clone<T>(value: T): T {
  return value !== null && typeof value === "object" ? structuredClone(value) : value;
}

function assertSafe(patch: unknown, at: string): void {
  if (Array.isArray(patch)) return; // arrays replace wholesale; their contents are data, not paths
  if (!isPlainObject(patch)) return;
  for (const [key, value] of Object.entries(patch)) {
    const path = `${at}/${escapePointerToken(key)}`;
    if (isUnsafeKey(key)) throw new UnsafeKeyError(key, path);
    assertSafe(value, path);
  }
}

/** `target` is already a private copy, so it may be modified in place. */
function merge(target: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return clone(patch);
  const result: Record<string, unknown> = isPlainObject(target) ? target : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete result[key];
    } else {
      result[key] = merge(result[key], value);
    }
  }
  return result;
}

/**
 * RFC 7386 MergePatch(target, patch): objects merge recursively, `null` removes a key, anything else
 * (arrays included) replaces. Returns a new value that shares no mutable structure with `target` or
 * `patch`. Throws UnsafeKeyError (with the key's JSON Pointer) if the patch contains a `__proto__`,
 * `constructor` or `prototype` key at any object depth.
 */
export function applyMergePatch(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown>;
export function applyMergePatch(target: unknown, patch: unknown): unknown;
export function applyMergePatch(target: unknown, patch: unknown): unknown {
  assertSafe(patch, "");
  return merge(clone(target), patch);
}

/**
 * The inverse of `applyMergePatch` (RFC 7386): a merge patch that turns `from` into `to`, so that
 * `applyMergePatch(from, createMergePatch(from, to))` deep-equals `to`. Keys missing from `to` become
 * `null` (removal), changed plain objects recurse, everything else (arrays, scalars, type changes)
 * is replaced whole; unchanged keys are omitted. Pure; never shares structure with its inputs.
 *
 * Limitation inherent to RFC 7386: a `null` VALUE inside a plain object of `to` cannot be expressed
 * (`null` means "remove"), so the round trip only holds when `to` has no `null` values outside
 * arrays. Callers that need an exact result must verify the round trip (HistoryService does).
 */
export function createMergePatch(
  from: Record<string, unknown>,
  to: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(from)) {
    if (from[key] !== undefined && (!Object.hasOwn(to, key) || to[key] === undefined)) patch[key] = null;
  }
  for (const [key, value] of Object.entries(to)) {
    if (value === undefined) continue;
    const previous = Object.hasOwn(from, key) ? from[key] : undefined;
    if (deepEqual(previous, value)) continue;
    if (isPlainObject(previous) && isPlainObject(value)) {
      const nested = createMergePatch(previous, value);
      if (Object.keys(nested).length > 0) patch[key] = nested;
    } else {
      patch[key] = clone(value);
    }
  }
  return patch;
}
