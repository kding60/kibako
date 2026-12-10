// Uploaded photo URLs (spec 07 §4.3): a record stores `/media/<id>`; the browser asks for one of the
// three stored sizes, `?size=s|m|l` (480 / 1200 / 1600 px wide, never enlarged).
import type { MediaSize } from "@core/domain";
import { MEDIA_SIZES, MEDIA_WIDTHS } from "@core/domain/client";

export function mediaUrl(src: string, size: MediaSize): string {
  return `${src}?size=${size}`;
}

/** `srcset` for an uploaded photo: every stored size with its nominal width. */
export function mediaSrcSet(src: string): string {
  return MEDIA_SIZES.map((s) => `${mediaUrl(src, s)} ${MEDIA_WIDTHS[s]}w`).join(", ");
}
