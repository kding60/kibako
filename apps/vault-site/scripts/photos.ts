// Photos for the site, re-encoded: smaller, upright, and without the time and place they were taken.
import sharp from "sharp";
import { PHOTO_SIZES } from "../src/model.ts";

/** Only these reach the decoder, told by their first bytes, never by their name. */
function isPhoto(bytes: Uint8Array): boolean {
  const has = (signature: number[], at = 0) => signature.every((b, i) => bytes[at + i] === b);
  return (
    has([0xff, 0xd8, 0xff]) ||
    has([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    (has([0x52, 0x49, 0x46, 0x46]) && has([0x57, 0x45, 0x42, 0x50], 8))
  );
}

/** Each size as WebP, never enlarged; null when it is not a JPEG, PNG or WebP that can be read. */
export async function resizePhoto(bytes: Uint8Array): Promise<{ size: string; bytes: Buffer }[] | null> {
  if (!isPhoto(bytes)) return null;
  const photo = sharp(bytes, { limitInputPixels: 100_000_000 }).rotate().toColourspace("srgb");
  try {
    return await Promise.all(
      Object.entries(PHOTO_SIZES).map(async ([size, width]) => ({
        size,
        bytes: await photo
          .clone()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: 78 })
          .toBuffer(),
      })),
    );
  } catch {
    return null;
  }
}
