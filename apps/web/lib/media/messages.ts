// Photo uploads (spec 07): the wire shapes shared by the routes, server actions and the photo control,
// and the one place that turns a domain MediaError into the words people read. Client-safe.
import type { MediaError, MediaUsage, MediaUsageLevel } from "@core/domain";
import { MAX_UPLOAD_BYTES } from "@core/domain/client";

/** `MediaUsage` as JSON (dates as ISO strings). */
export interface MediaUsageDto {
  usedBytes: number;
  usedCount: number;
  heldBytes: number;
  heldCount: number;
  unsavedBytes: number;
  unsavedCount: number;
  limitBytes: number;
  nextReleaseAt: string | null;
  level: MediaUsageLevel;
  photosLeft: number;
  holdDays: number;
}

export interface UploadedPhotoDto {
  id: string;
  src: string;
  width: number;
  height: number;
  usage: MediaUsageDto;
}

export interface MediaErrorDto {
  code: MediaError["code"] | "UNAUTHENTICATED" | "FORBIDDEN" | "BAD_REQUEST";
  message: string;
  usage?: MediaUsageDto;
  retryAfterSeconds?: number;
}

export type UploadResponse = ({ ok: true } & UploadedPhotoDto) | { ok: false; error: MediaErrorDto };

export function usageDto(u: MediaUsage): MediaUsageDto {
  return { ...u, nextReleaseAt: u.nextReleaseAt ? u.nextReleaseAt.toISOString() : null };
}

/** "86 MB", "1.4 MB", "640 KB": binary units, as the quota is set in MB (MEDIA_QUOTA_MB). */
export function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 10) return `${Math.round(mb)} MB`;
  if (mb >= 1) return `${Math.round(mb * 10) / 10} MB`;
  return `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1024))} KB`;
}

/**
 * "86 MB of 200 MB": both sides of a usage line. Within 10 % of the limit both get one decimal, the
 * used side rounded down, so a nearly full store never reads "17 MB of 17 MB".
 */
export function formatUsage(usedBytes: number, limitBytes: number): { used: string; limit: string } {
  const mib = 1024 * 1024;
  if (usedBytes < limitBytes && usedBytes >= 0.9 * limitBytes && limitBytes >= mib) {
    const used = Math.floor((usedBytes / mib) * 10) / 10;
    const limit = Math.round((limitBytes / mib) * 10) / 10;
    return { used: `${used.toFixed(1)} MB`, limit: `${limit.toFixed(1)} MB` };
  }
  return { used: formatBytes(usedBytes), limit: formatBytes(limitBytes) };
}

/** "18 January" (or with the year when it is not this year). Server and client agree: UTC date. */
export function formatReleaseDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(d.getUTCFullYear() === now.getUTCFullYear() ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

/** The owner's copy for a full store (Coordinator addendum, spec 07 §5). */
export function storageFullMessage(limitBytes: number): string {
  return `Your photo storage is full (${formatBytes(limitBytes)}). Remove photos you no longer need in Settings → Storage.`;
}

export function mediaErrorMessage(error: MediaError): string {
  switch (error.code) {
    case "MEDIA_REJECTED":
      switch (error.reason) {
        case "empty":
          return "That file is empty. Choose a photo.";
        case "too_large":
          return `That photo is still larger than ${formatBytes(error.maxBytes)} after shrinking. Try a smaller one.`;
        case "unsupported_type":
        case "undecodable":
          return "That file isn't a photo we can read. Choose a JPEG, PNG or WebP photo.";
        case "too_many_pixels":
          return "That image is too large to process. Choose a photo under 40 megapixels.";
        case "too_small":
          return `That photo is too small. Choose one at least ${error.minEdge} pixels on each side.`;
      }
      return "That photo could not be used.";
    case "QUOTA_EXCEEDED": {
      const u = error.usage;
      if (error.ceiling === "held") {
        const when = u.nextReleaseAt
          ? ` Space frees up from ${formatReleaseDate(u.nextReleaseAt.toISOString())}.`
          : "";
        return `Your photo storage is full (${formatBytes(u.limitBytes)}), counting photos kept so you can undo.${when}`;
      }
      if (u.level === "full") return storageFullMessage(u.limitBytes);
      return `This photo doesn't fit in the ${formatBytes(u.limitBytes - u.usedBytes)} you have left. Remove photos you no longer need in Settings → Storage.`;
    }
    case "RATE_LIMITED":
      return `That's a lot of photos at once. Try again in ${Math.max(1, error.retryAfterSeconds)} seconds.`;
    case "NOT_FOUND":
      return "That photo no longer exists.";
    case "READ_ONLY_DEMO":
      return error.message;
  }
}

/** The client-side cap, same as the server's (spec 07 §4.1). */
export const UPLOAD_MAX_BYTES = MAX_UPLOAD_BYTES;
