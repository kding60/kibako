// A record's photo: where the image is, as the place that draws it resolved it, and what it shows.
import { isPlainObject } from "../json.ts";

export interface PhotoValue {
  src: string;
  alt: string;
  /** Other sizes of it, as an `<img srcset>`. */
  srcSet?: string;
  /** A small one for swatches; without it `src` is used. */
  thumb?: string;
}

/** The value as a photo, or undefined when it is not one. */
export function readPhoto(value: unknown): PhotoValue | undefined {
  return isPlainObject(value) && typeof value.src === "string" && typeof value.alt === "string"
    ? (value as unknown as PhotoValue)
    : undefined;
}
