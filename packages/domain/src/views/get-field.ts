// Safe read of a FieldRef ("data.a.b") from a record's data. Never throws.
import { isPlainObject, isUnsafeKey } from "../json.ts";

/**
 * Read `ref` (e.g. `"data.macros.calories"`) from a record's `data` object.
 * Returns `undefined` when the ref is malformed, any segment is missing, a segment is unsafe
 * (`__proto__`, `constructor`, `prototype`), or an intermediate value is not a plain object.
 * Only own properties are read.
 */
export function getField(data: unknown, ref: string): unknown {
  if (typeof ref !== "string") return undefined;
  const segments = ref.split(".");
  if (segments[0] !== "data" || segments.length < 2) return undefined;
  let current: unknown = data;
  for (const segment of segments.slice(1)) {
    if (segment === "" || isUnsafeKey(segment)) return undefined;
    if (!isPlainObject(current) || !Object.hasOwn(current, segment)) return undefined;
    current = current[segment];
  }
  return current;
}

/** `"data.a.b"` → `["a", "b"]`; `null` for malformed or unsafe refs. */
export function fieldRefSegments(ref: string): string[] | null {
  const segments = ref.split(".");
  if (segments[0] !== "data" || segments.length < 2) return null;
  const rest = segments.slice(1);
  if (rest.some((s) => s === "" || isUnsafeKey(s))) return null;
  return rest;
}
