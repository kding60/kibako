import { isPlainObject } from "../json.ts";

/**
 * Postgres `jsonb @> jsonb` containment semantics:
 * objects contain objects key-wise (recursively), arrays contain arrays when every needle element is
 * contained in some haystack element, scalars must be equal. A top-level array also contains a bare scalar.
 */
export function jsonContains(haystack: unknown, needle: unknown, topLevel = true): boolean {
  if (isPlainObject(needle)) {
    if (!isPlainObject(haystack)) return false;
    return Object.entries(needle).every(
      ([k, v]) => Object.hasOwn(haystack, k) && jsonContains(haystack[k], v, false),
    );
  }
  if (Array.isArray(needle)) {
    if (!Array.isArray(haystack)) return false;
    return needle.every((n) => haystack.some((h) => jsonContains(h, n, false)));
  }
  if (Array.isArray(haystack)) {
    return topLevel && haystack.some((h) => !Array.isArray(h) && !isPlainObject(h) && h === needle);
  }
  return haystack === needle;
}
