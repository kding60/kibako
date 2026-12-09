// A record's photo (spec 01 "Change (2026-12-07): recipe photos"; uploads: spec 07). Pure: the shape
// packs store, the one parser every renderer uses before an `<img>` sees the value, and the walkers
// the write path uses to find photos in record data (pack-agnostic: no pack is named here).
import { z } from "zod";
import { escapePointerToken, isPlainObject } from "../json.ts";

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

const httpUrl = z.url({ protocol: /^https?$/, error: "Use an http:// or https:// URL" });

export const photoCreditSchema = z
  .strictObject({
    author: z.string().trim().min(1).max(200).describe("Who made the photo, as the source credits them."),
    license: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'The licence\'s short name, e.g. "CC BY 4.0" or "Public domain". Absent for a photo taken from a record\'s source link (spec 08).',
      ),
    source_url: httpUrl
      .max(2000)
      .describe("The photo's page at its source (http(s)), which states the licence."),
  })
  .describe("Attribution shown under the photo.");

export const photoValueSchema = z.strictObject({
  src: z
    .string()
    .regex(PHOTO_SRC_PATTERN, "An uploaded photo, /media/<id>")
    .describe("The uploaded photo, /media/<id>. Set by the dashboard's upload control only."),
  alt: z
    .string()
    .trim()
    .min(1, "Describe the photo in a few words.")
    .max(300)
    .describe('What the photo shows, starting with the dish, e.g. "Pad thai with lime and peanuts".'),
  credit: photoCreditSchema.optional(),
  /**
   * `source_link` (spec 08): the server took this photo from the record's own source link (a system
   * action). The caption then reads "Photo from <site>". Absent for uploads.
   */
  origin: z.literal("source_link").optional().describe("Set by the server only."),
});

export type PhotoValue = z.infer<typeof photoValueSchema>;

/** The stored value as a photo (uploaded or legacy), or undefined when it is not a valid one. Never throws. */
export function readPhoto(value: unknown): PhotoValue | undefined {
  const parsed = photoValueSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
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

export interface FoundPhoto {
  /** JSON Pointer into the record data, e.g. "/photo". */
  pointer: string;
  /** The object keys leading to it (`["photo"]`), for merge patches and field refs. */
  segments: string[];
  photo: PhotoValue;
  /** Set for an uploaded photo. */
  mediaId?: string;
}

/**
 * Every photo value in record data, reached through object keys only (photos inside lists are not
 * photos for the media layer, spec 07 D7). Depth-first, keys in insertion order.
 */
export function collectPhotos(data: unknown): FoundPhoto[] {
  const out: FoundPhoto[] = [];
  const walk = (value: unknown, segments: string[]) => {
    if (!isPlainObject(value)) return;
    const photo = segments.length > 0 ? readPhoto(value) : undefined;
    if (photo) {
      const mediaId = mediaIdOf(photo.src);
      out.push({
        pointer: segments.map((s) => `/${escapePointerToken(s)}`).join(""),
        segments,
        photo,
        ...(mediaId ? { mediaId } : {}),
      });
      return;
    }
    for (const [key, child] of Object.entries(value)) walk(child, [...segments, key]);
  };
  walk(data, []);
  return out;
}

/** Media ids referenced by the photos in record data (deduplicated). */
export function mediaIdsIn(data: unknown): Set<string> {
  return new Set(collectPhotos(data).flatMap((p) => (p.mediaId ? [p.mediaId] : [])));
}

/**
 * Pointers whose photo differs between two data states (added, removed or changed in any key).
 * `previous` null = a create. Used by the "agents may not touch photos" rule (spec 07 D5).
 */
export function photoChanges(previous: unknown, next: unknown): string[] {
  const key = (p: FoundPhoto) => JSON.stringify(p.photo);
  const before = new Map(collectPhotos(previous).map((p) => [p.pointer, key(p)]));
  const after = new Map(collectPhotos(next).map((p) => [p.pointer, key(p)]));
  const pointers = new Set([...before.keys(), ...after.keys()]);
  return [...pointers].filter((p) => before.get(p) !== after.get(p)).sort();
}
