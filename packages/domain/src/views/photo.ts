// A record's photo (spec 01 "Change (2026-12-07): recipe photos"; uploads: spec 07). Pure: the shape
// packs store, the one parser every renderer uses before an `<img>` sees the value, and the walkers
// the write path uses to find photos in record data (pack-agnostic: no pack is named here).
import { z } from "zod";
import { escapePointerToken, isPlainObject } from "../json.ts";
import {
  LEGACY_PHOTO_SRC_PATTERN,
  MEDIA_SRC_PATTERN,
  mediaIdOf,
  PHOTO_SRC_PATTERN,
  type PhotoValue,
  readPhoto,
  readRenderablePhoto,
} from "./photo-read.ts";

export {
  LEGACY_PHOTO_SRC_PATTERN,
  MEDIA_SRC_PATTERN,
  mediaIdOf,
  PHOTO_SRC_PATTERN,
  type PhotoValue,
  readPhoto,
  readRenderablePhoto,
};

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
