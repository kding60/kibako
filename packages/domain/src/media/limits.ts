// Media limits and sizes (spec 07 §4–6). One place for every number the service and UI share.
import type { MediaSize } from "../ports.ts";

/** Request body cap: under Vercel's 4.5 MB function body limit. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Stored widths (never enlarged): 1x cards / 2x cards and the md+ spread / 2x tablets below md. */
export const MEDIA_WIDTHS: Readonly<Record<MediaSize, number>> = Object.freeze({ s: 480, m: 1200, l: 1600 });
export const MEDIA_SIZES: readonly MediaSize[] = ["s", "m", "l"];

/** Content type of every stored size. */
export const MEDIA_CONTENT_TYPE = "image/webp";

/** Measured average of the three sizes together on the 14 demo photos (spec 07 §6). */
export const MEDIA_AVERAGE_PHOTO_BYTES = 244 * 1024;

export interface MediaLimits {
  /** Per-user quota (bytes) counted over photos in use and unsaved uploads. */
  quotaBytes: number;
  /** Uploads per user per minute. */
  uploadsPerMinute: number;
  /** An unattached upload (never saved into a record) is deleted after this many hours. */
  unattachedHours: number;
  /** A photo held only for undo is deleted this many days after it was removed or replaced. */
  holdDays: number;
  /** Presigned URL lifetime (seconds). */
  urlTtlSeconds: number;
  /** Decompression-bomb guard. */
  maxInputPixels: number;
  /** Shortest accepted edge (px). */
  minEdge: number;
}

export const DEFAULT_MEDIA_LIMITS: Readonly<MediaLimits> = Object.freeze({
  quotaBytes: 200 * 1024 * 1024,
  uploadsPerMinute: 30,
  unattachedHours: 24,
  holdDays: 30,
  urlTtlSeconds: 3600,
  maxInputPixels: 40_000_000,
  minEdge: 200,
});

/** Usage level for the UI: a calm notice from 80 %, a stronger one from 95 %, refusal at 100 %. */
export type MediaUsageLevel = "ok" | "warn" | "critical" | "full";

export function usageLevel(usedBytes: number, limitBytes: number): MediaUsageLevel {
  if (limitBytes <= 0 || usedBytes >= limitBytes) return "full";
  const share = usedBytes / limitBytes;
  if (share >= 0.95) return "critical";
  if (share >= 0.8) return "warn";
  return "ok";
}
