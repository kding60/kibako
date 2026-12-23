// Photos are copied next to the pages in the web app's three sizes. A photo is `/media/<id>` in the data;
// `base` is where the site lives.
import type { MediaSize } from "@core/domain";
import { MEDIA_SIZES, MEDIA_WIDTHS } from "@core/domain/client";

let base = "/";
export function setMediaBase(path: string): void {
  base = path;
}

export function mediaUrl(src: string, size: MediaSize): string {
  return `${base}media/${src.slice("/media/".length)}-${size}.webp`;
}

export function mediaSrcSet(src: string): string {
  return MEDIA_SIZES.map((s) => `${mediaUrl(src, s)} ${MEDIA_WIDTHS[s]}w`).join(", ");
}
