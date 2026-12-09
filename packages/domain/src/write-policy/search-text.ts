// Lexical search text for records.search_text (spec 03 §3).
import { isPlainObject } from "../json.ts";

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
    for (const item of Object.values(value)) collect(item, out);
  }
}

/** All string leaves and numbers, depth-first in key order, joined with spaces; capped at 20k chars. */
export function flattenSearchText(data: unknown): string {
  const parts: string[] = [];
  collect(data, parts);
  return parts.join(" ").slice(0, MAX_SEARCH_TEXT_LENGTH);
}
