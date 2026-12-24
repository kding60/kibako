// What a card cover shows for a record: its photo, else a dish-type icon picked by the cover's rules.
import { getField } from "./get-field.ts";
import { type PhotoValue, readPhoto } from "./photo.ts";
import type { CoverIcon, CoverSpec } from "./schema.ts";

/** Lowercase, accents removed ("Ragù" → "ragu"), trimmed. */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/** Words of the folded text, separated by single spaces ("Slow-Cooked Ragù" → "slow cooked ragu"). */
function words(text: string): string {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "")
    .join(" ");
}

/** The value equals the term, or holds it as a whole word or phrase ("weeknight pad thai" ∋ "pad thai"). */
function matches(value: string, term: string): boolean {
  const t = words(term);
  if (t === "") return false;
  return fold(value) === fold(term) || ` ${words(value)} `.includes(` ${t} `);
}

function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return [];
}

/**
 * The cover's line icon for a record: the first rule whose field matches, else the fallback.
 * Undefined when the cover declares no icon.
 */
export function coverIcon(cover: CoverSpec, data: Record<string, unknown>): CoverIcon | undefined {
  if (!cover.icon) return undefined;
  for (const rule of cover.icon.rules ?? []) {
    const values = stringsOf(getField(data, rule.field));
    const found = values.some((v) => rule.any_of.some((term) => matches(v, term)));
    if (found) return rule.icon;
  }
  return cover.icon.fallback;
}

/** The record's photo for this cover, if the cover shows one and the record has it. */
export function coverPhoto(cover: CoverSpec, data: Record<string, unknown>): PhotoValue | undefined {
  return cover.photo_field ? readPhoto(getField(data, cover.photo_field)) : undefined;
}
