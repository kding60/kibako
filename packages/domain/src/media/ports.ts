// Media ports (spec 07): object storage and image processing. Implemented by @core/media (local
// filesystem, Cloudflare R2, sharp) and by fakes in tests. The domain never sees a file system,
// an HTTP client or an image codec.

export interface MediaStore {
  /** Writes (or overwrites) one object. Throws on infrastructure failure. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Idempotent: deleting a key that does not exist succeeds. */
  delete(key: string): Promise<void>;
  /**
   * A short-lived URL the browser may GET directly (R2 presigned URL), or `null` when this store has
   * none (local filesystem): the app then streams `get(key)`. Stable for a while (spec 07 §4.5) so
   * browsers can reuse their cached copy.
   */
  signedGetUrl(key: string, ttlSeconds: number): Promise<{ url: string; expiresAt: Date } | null>;
  /** The object, or `null` if it does not exist. */
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
}

export interface ImageSpec {
  /** The type sniffed from the magic bytes: the decoder must agree, or the input is `undecodable`. */
  sniffed: "image/jpeg" | "image/png" | "image/webp";
  /** Output widths, ascending (never enlarged beyond the source). */
  widths: readonly number[];
  /** Refuse inputs whose header declares more pixels than this (decompression-bomb guard). */
  maxInputPixels: number;
  /** Refuse inputs with an edge shorter than this (after orientation). */
  minEdge: number;
}

export type ImageRejection = "undecodable" | "too_many_pixels" | "too_small";

export interface ProcessedVariant {
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface ProcessedImage {
  /** Content type of every variant ("image/webp"). */
  contentType: string;
  /** One per `ImageSpec.widths` entry, same order. Auto-rotated, metadata stripped. */
  variants: ProcessedVariant[];
}

export interface ImageProcessor {
  /** Decodes, orients, strips metadata and re-encodes. Expected failures are values, never throws for bad input. */
  process(
    bytes: Uint8Array,
    spec: ImageSpec,
  ): Promise<{ ok: true; value: ProcessedImage } | { ok: false; reason: ImageRejection }>;
}
