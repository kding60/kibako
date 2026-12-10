// Pure, zero-dependency photo parsing for client & server renderers.
// Matches `photoValueSchema` in `./photo.ts` (strict keys, src pattern, trimmed alt, http(s) credit).
import { isPlainObject } from "../json.ts";

/**
 * An uploaded photo (spec 07): `/media/<uuid>`, served by the app's authenticated media route. The
 * id is a lowercase canonical UUID; nothing else (no query, fragment, `..`, host) can get through.
 */
export const MEDIA_SRC_PATTERN = /^\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * Legacy bundled demo photo path (`/recipe-photos/<file>.jpg`, 2026-12-07). Still accepted in stored
 * data so databases seeded before uploads keep validating, but inert (spec 07 D9): renderers ignore
 * it and no write may introduce one.
 */
export const LEGACY_PHOTO_SRC_PATTERN =
  /^\/recipe-photos\/[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?\.(?:jpg|jpeg|png|webp)$/;

/** Every `src` a stored photo may have: an uploaded photo, or an inert legacy path. */
export const PHOTO_SRC_PATTERN = new RegExp(`${MEDIA_SRC_PATTERN.source}|${LEGACY_PHOTO_SRC_PATTERN.source}`);

export interface PhotoCredit {
  author: string;
  license?: string;
  source_url: string;
}

export interface PhotoValue {
  src: string;
  alt: string;
  credit?: PhotoCredit;
  origin?: "source_link";
}

function isHttpUrl(value: string): boolean {
  if (value.length > 2000) return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function parseCredit(value: unknown): PhotoCredit | undefined {
  if (!isPlainObject(value)) return undefined;
  for (const key of Object.keys(value)) {
    if (key !== "author" && key !== "license" && key !== "source_url") return undefined;
  }
  if (typeof value.author !== "string" || typeof value.source_url !== "string") return undefined;
  const author = value.author.trim();
  if (author.length < 1 || author.length > 200) return undefined;
  if (!isHttpUrl(value.source_url)) return undefined;
  if (value.license !== undefined) {
    if (typeof value.license !== "string") return undefined;
    const license = value.license.trim();
    if (license.length < 1 || license.length > 100) return undefined;
    return { author, license, source_url: value.source_url };
  }
  return { author, source_url: value.source_url };
}

/** The stored value as a photo (uploaded or legacy), or undefined when it is not a valid one. Never throws. */
export function readPhoto(value: unknown): PhotoValue | undefined {
  if (!isPlainObject(value)) return undefined;
  for (const key of Object.keys(value)) {
    if (key !== "src" && key !== "alt" && key !== "credit" && key !== "origin") return undefined;
  }
  if (typeof value.src !== "string" || !PHOTO_SRC_PATTERN.test(value.src)) return undefined;
  if (typeof value.alt !== "string") return undefined;
  const alt = value.alt.trim();
  if (alt.length < 1 || alt.length > 300) return undefined;
  let credit: PhotoCredit | undefined;
  if (value.credit !== undefined) {
    credit = parseCredit(value.credit);
    if (!credit) return undefined;
  }
  if (value.origin !== undefined && value.origin !== "source_link") return undefined;
  return {
    src: value.src,
    alt,
    ...(credit ? { credit } : {}),
    ...(value.origin ? { origin: value.origin } : {}),
  };
}

/** The media id of an uploaded photo's `src`, else undefined (legacy paths and anything else). */
export function mediaIdOf(src: string): string | undefined {
  return MEDIA_SRC_PATTERN.exec(src)?.[1];
}

/** A photo a page can show: an uploaded one. Legacy bundled paths are no longer served (spec 07 D9). */
export function readRenderablePhoto(value: unknown): PhotoValue | undefined {
  const photo = readPhoto(value);
  return photo && mediaIdOf(photo.src) ? photo : undefined;
}
