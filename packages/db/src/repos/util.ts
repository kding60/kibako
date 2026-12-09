const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids that are not UUIDs can never match a row; checking first avoids a Postgres cast error. */
export function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

/** Escapes LIKE/ILIKE metacharacters (default escape character is backslash). */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The exact whitespace set of JS `String.prototype.trim` (ECMAScript WhiteSpace + LineTerminator),
 * as a regex character class body for Postgres. Passed as a bind parameter, so the characters are
 * literal; `btrim(x)` would only strip ASCII spaces.
 */
const JS_TRIM_CLASS = "\t\n\u000b\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
export const JS_TRIM_REGEX = `^[${JS_TRIM_CLASS}]+|[${JS_TRIM_CLASS}]+$`;
