// Small JSON helpers (pure, no dependencies).

export type JsonObject = Record<string, unknown>;

/** Keys that must never be traversed or written: they reach Object.prototype. */
export const UNSAFE_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.has(key);
}

/** A non-null, non-array object (JSON "object"). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Escape one JSON Pointer reference token (RFC 6901). */
export function escapePointerToken(token: string | number): string {
  return String(token).replaceAll("~", "~0").replaceAll("/", "~1");
}

/** Build a JSON Pointer from path segments; `[]` is the root pointer `""`. */
export function toJsonPointer(path: ReadonlyArray<PropertyKey>): string {
  return path.map((segment) => `/${escapePointerToken(String(segment))}`).join("");
}
