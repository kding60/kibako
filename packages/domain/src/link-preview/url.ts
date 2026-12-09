// URL rules for previews (spec 08 L11, §2). Pure: no DNS, no network.
import { PREVIEW_TEXT_LIMITS } from "./limits.ts";

const YOUTUBE_HOSTS = ["youtube.com", "youtu.be", "youtube-nocookie.com"];

/**
 * The link as stored and fetched: http(s) only, credentials and fragment removed, ≤ 2048 characters.
 * Undefined for anything else (the page shows such a value as an inert or plain link).
 */
export function normalizePreviewUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const text = raw.trim();
  if (text === "" || text.length > PREVIEW_TEXT_LIMITS.url) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.hostname === "") return undefined;
  url.username = "";
  url.password = "";
  url.hash = "";
  const out = url.toString();
  return out.length > PREVIEW_TEXT_LIMITS.url ? undefined : out;
}

/** Whether the host is YouTube (out of scope: a plain link, never fetched). */
export function isYouTubeHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return YOUTUBE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** Port 80/443 (explicit or the scheme's default), the only ones the fetcher will use. */
export function hasStandardPort(url: URL): boolean {
  return url.port === "" || url.port === "80" || url.port === "443";
}

/** A link the server may fetch a preview for (after `normalizePreviewUrl`). */
export function isPreviewable(normalized: string): boolean {
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return false;
  }
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    hasStandardPort(url) &&
    !isYouTubeHost(url.hostname)
  );
}

/** "seriouseats.com" for "https://www.seriouseats.com/x": the label when a page names no site. */
export function siteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

/**
 * An image URL declared by a page, resolved against `base` (then the page): http(s), ports 80/443,
 * no credentials, ≤ 2048 characters. Anything else (data:, javascript:, ftp:, a private port) → undefined.
 */
export function resolveImageUrl(raw: string, pageUrl: string, baseHref?: string): string | undefined {
  const value = raw.trim();
  if (value === "" || value.length > PREVIEW_TEXT_LIMITS.url) return undefined;
  let base = pageUrl;
  if (baseHref) {
    try {
      const b = new URL(baseHref, pageUrl);
      if (b.protocol === "http:" || b.protocol === "https:") base = b.toString();
    } catch {
      // ignore a broken <base>
    }
  }
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return undefined;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !hasStandardPort(url)) return undefined;
  url.username = "";
  url.password = "";
  url.hash = "";
  const out = url.toString();
  return out.length > PREVIEW_TEXT_LIMITS.url ? undefined : out;
}
