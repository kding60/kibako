// ImageProcessor on sharp (spec 07 D4/§4.1): header probe (pixel limit, minimum edge), then auto-rotate,
// sRGB, three WebP sizes, no metadata. Never keeps or returns the input bytes.
import type { ImageProcessor, ImageRejection, ImageSpec, ProcessedImage } from "@core/domain";
import sharp, { type Metadata, type SharpOptions } from "sharp";

/** WebP quality / effort measured in spec 07 §6. */
export const WEBP_OPTIONS = { quality: 78, effort: 4 } as const;

// One libvips thread per request: a serverless function has 1-2 vCPUs and uploads are rare.
sharp.concurrency(1);
// No libvips operation cache: inputs are never repeated.
sharp.cache(false);

/** EXIF orientations 5–8 swap width and height. */
const SHARP_FORMAT: Record<ImageSpec["sniffed"], string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

function oriented(meta: Metadata): { width: number; height: number } {
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  return (meta.orientation ?? 1) >= 5 ? { width: h, height: w } : { width: w, height: h };
}

export class SharpImageProcessor implements ImageProcessor {
  async process(
    bytes: Uint8Array,
    spec: ImageSpec,
  ): Promise<{ ok: true; value: ProcessedImage } | { ok: false; reason: ImageRejection }> {
    const options: SharpOptions = {
      limitInputPixels: spec.maxInputPixels,
      failOn: "error",
      sequentialRead: true,
      animated: false,
    };
    let meta: Metadata;
    try {
      // Header only: no pixel data decoded yet.
      meta = await sharp(bytes, options).metadata();
    } catch (error) {
      // libvips refuses from the header when the declared size passes limitInputPixels.
      const message = error instanceof Error ? error.message : "";
      return { ok: false, reason: /pixel limit/i.test(message) ? "too_many_pixels" : "undecodable" };
    }
    // The decoder must agree with the magic-byte sniff (no format confusion between the two).
    if (meta.format !== SHARP_FORMAT[spec.sniffed]) return { ok: false, reason: "undecodable" };
    const { width, height } = oriented(meta);
    if (width * height > spec.maxInputPixels || width <= 0 || height <= 0) {
      return { ok: false, reason: width * height > spec.maxInputPixels ? "too_many_pixels" : "undecodable" };
    }
    if (Math.min(width, height) < spec.minEdge) return { ok: false, reason: "too_small" };

    try {
      const base = sharp(bytes, options).rotate().toColourspace("srgb");
      const variants = await Promise.all(
        spec.widths.map(async (target) => {
          const { data, info } = await base
            .clone()
            .resize({ width: target, withoutEnlargement: true })
            .webp(WEBP_OPTIONS)
            .toBuffer({ resolveWithObject: true });
          return { width: info.width, height: info.height, bytes: new Uint8Array(data) };
        }),
      );
      return { ok: true, value: { contentType: "image/webp", variants } };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/pixel limit/i.test(message)) return { ok: false, reason: "too_many_pixels" };
      return { ok: false, reason: "undecodable" };
    }
  }
}
