// Pure helpers for the card design (covers, avatars, joined subtitles, summed facts).
import type { CardSpec, CoverIcon, CoverSpec, FieldRef, SubtitleSpec } from "@core/vault/view";
import { getField, type PhotoValue, readPhoto } from "@core/vault/view";
import type { CSSProperties } from "react";
import { scalarText, toFiniteNumber } from "./format.ts";

export const TINT_COUNT = 8;

/** Stable tint index 0..7 for a value (FNV-1a over the trimmed, lowercased text). */
export function tintIndex(value: string): number {
  let hash = 0x811c9dc5;
  for (const ch of value.trim().toLowerCase()) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % TINT_COUNT;
}

/** CSS custom properties for a tinted surface (`--cover-bg` / `--cover-ink`, from `--tint-N` in views.css). */
export function tintStyle(value: string): CSSProperties {
  const i = tintIndex(value);
  return { "--cover-bg": `var(--tint-${i})`, "--cover-ink": `var(--tint-${i}-ink)` } as CSSProperties;
}

/** First letter of the text (whole grapheme for most scripts), uppercased; "" for empty text. */
export function initialOf(text: string): string {
  const first = Array.from(text.trim().replace(/^[^\p{L}\p{N}]+/u, ""))[0];
  // Fixed locale: the browser's (e.g. Turkish "i" → "İ") must not differ from the server's.
  return first ? first.toLocaleUpperCase("en-US") : "";
}

/** Up to two initials: first and last word ("Sarah Jenkins" → "SJ", "Mum" → "M"). */
export function initialsOf(text: string): string {
  const words = text
    .trim()
    .split(/\s+/)
    .map((w) => initialOf(w))
    .filter((w) => w !== "");
  if (words.length === 0) return "";
  if (words.length === 1) return words[0] ?? "";
  return `${words[0]}${words.at(-1)}`;
}

/** The subtitle's present parts, in order ("VP Engineering", "Acme"); empty when none is set. */
export function subtitleParts(data: Record<string, unknown>, spec: SubtitleSpec | undefined): string[] {
  if (spec === undefined) return [];
  const fields = typeof spec === "string" ? [spec] : spec.fields;
  return fields
    .map((f) => scalarText(getField(data, f))?.trim())
    .filter((p): p is string => p !== undefined && p !== "");
}

/** Whether a record has the picture its card's cover shows. */
export const hasPicture = (cover: CoverSpec, data: Record<string, unknown>): boolean =>
  cover.photo_field !== undefined && readPhoto(getField(data, cover.photo_field)) !== undefined;

/**
 * The card for these records. A wall of empty tall covers says nothing, so until one of them has a picture they
 * are plain cards with all their words. Beside a tall cover there is no room for an excerpt, and what is
 * written on a cover is not said again under it.
 */
export function forCovers(card: CardSpec, pictured: boolean): CardSpec {
  const { cover, ...plain } = card;
  if (!cover) return card;
  if (cover.tall && !pictured) return plain;
  const { label_field, tall } = cover;
  return {
    ...card,
    ...(label_field ? { header: without(card.header, [label_field]) } : {}),
    body: tall ? card.body.filter((el) => el.type !== "excerpt") : card.body,
  };
}

/** A header whose subtitle leaves these fields out. */
function without(header: CardSpec["header"], fields: readonly FieldRef[]): CardSpec["header"] {
  const { subtitle, ...rest } = header;
  if (subtitle === undefined) return header;
  const { fields: all, separator } =
    typeof subtitle === "object" ? subtitle : { fields: [subtitle], separator: "" };
  const left = all.filter((f) => !fields.includes(f));
  return left.length > 0 ? { ...rest, subtitle: { fields: left, separator } } : rest;
}

/** The card without what is already said about every one shown, by a heading or by what was chosen above. */
export function withoutSaid(card: CardSpec, said: readonly FieldRef[]): CardSpec {
  if (said.length === 0) return card;
  const { cover, header, body } = card;
  const { label_field, ...plain } = cover ?? { field: "" };
  return {
    ...(cover ? { cover: label_field && said.includes(label_field) ? plain : cover } : {}),
    header: without(header, said),
    body: body.map((el) =>
      el.type === "facts"
        ? { ...el, items: el.items.filter((i) => Array.isArray(i.field) || !said.includes(i.field)) }
        : el,
    ),
  };
}

/** The parts of a subtitle that say something, each with its field, and what stands between them. */
export function subtitleFields(data: Record<string, unknown>, spec: SubtitleSpec | undefined) {
  const fields = spec === undefined ? [] : typeof spec === "string" ? [spec] : spec.fields;
  return {
    parts: fields.flatMap((field) => {
      const [text] = subtitleParts(data, field);
      return text === undefined ? [] : [{ field, text }];
    }),
    separator: typeof spec === "object" ? spec.separator : "",
  };
}

/** Subtitle text: one field, or the present parts of several joined by the separator. */
export function subtitleText(
  data: Record<string, unknown>,
  spec: SubtitleSpec | undefined,
): string | undefined {
  const parts = subtitleParts(data, spec);
  if (parts.length === 0) return undefined;
  return parts.join(typeof spec === "object" ? spec.separator : "");
}

/**
 * A fact's value: the field's value, or for several fields the sum of the numeric ones present
 * (undefined if none is a number).
 */
export function factValue(data: Record<string, unknown>, field: string | string[]): unknown {
  if (!Array.isArray(field)) return getField(data, field);
  const numbers = field.map((f) => toFiniteNumber(getField(data, f))).filter((n) => n !== undefined);
  return numbers.length > 0 ? numbers.reduce((a, b) => a + b, 0) : undefined;
}

/**
 * What a record's cover shows (card band, detail hero, swatch): its photo when it has a valid one,
 * else its tint and dish icon; the label either way. `alt` is the photo's own text, or the record's
 * name when the photo has none.
 */
export interface CoverFace {
  style: CSSProperties;
  label?: string;
  labelField?: FieldRef;
  photoField?: FieldRef;
  icon?: CoverIcon;
  photo?: PhotoValue;
  alt: string;
  tall?: true;
}

export function coverFace(cover: CoverSpec, data: Record<string, unknown>, title: string): CoverFace {
  const label = cover.label_field ? scalarText(getField(data, cover.label_field)) : undefined;
  const tintSource = (cover.tint_field && scalarText(getField(data, cover.tint_field))) || title;
  const name = scalarText(getField(data, cover.field)) || title;
  const photo = cover.photo_field ? readPhoto(getField(data, cover.photo_field)) : undefined;
  return {
    style: tintStyle(tintSource),
    alt: photo?.alt ?? name,
    ...(label ? { label, ...(cover.label_field ? { labelField: cover.label_field } : {}) } : {}),
    ...(photo ? { photo } : {}),
    ...(cover.photo_field ? { photoField: cover.photo_field } : {}),
    ...(cover.icon ? { icon: cover.icon } : {}),
    ...(cover.tall ? { tall: true } : {}),
  };
}
