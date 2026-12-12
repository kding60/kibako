// Lexical search text for records.search_text (spec 03 §3).
import { isPlainObject } from "../json.ts";
import { RECORD_REF_KEY } from "../views/related.ts";

export const MAX_SEARCH_TEXT_LENGTH = 20_000;

function collect(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
  } else if (typeof value === "number" && Number.isFinite(value)) {
    out.push(String(value));
  } else if (Array.isArray(value)) {
    for (const item of value) collect(item, out);
  } else if (isPlainObject(value)) {
    // Record ids are not words anyone searches for; a link's note is.
    for (const [key, item] of Object.entries(value)) if (key !== RECORD_REF_KEY) collect(item, out);
  }
}

/** All string leaves and numbers (record ids excepted), depth-first in key order, joined with spaces; capped at 20k chars. */
export function flattenSearchText(data: unknown): string {
  const parts: string[] = [];
  collect(data, parts);
  return parts.join(" ").slice(0, MAX_SEARCH_TEXT_LENGTH);
}
