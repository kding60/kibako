// The viewer's time zone, for the places that print a clock time or group by calendar day (Activity,
// History). Same idea as the theme (lib/theme.ts): the choice travels in a cookie, so the server
// renders the right text the first time and nothing is patched up after hydration. The cookie is
// written by `TimeZoneSync` from the browser's own zone; until it exists (the very first request)
// the server falls back to UTC and the page refreshes itself once.

export const TIME_ZONE_COOKIE = "tz";
export const DEFAULT_TIME_ZONE = "UTC";
/** One year. */
export const TIME_ZONE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** An IANA zone name the runtime accepts ("Europe/Madrid"), or UTC for anything else. */
export function parseTimeZone(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) return DEFAULT_TIME_ZONE;
  // Cookie values arrive percent-encoded ("America%2FLos_Angeles").
  let name = value;
  try {
    name = decodeURIComponent(value);
  } catch {
    return DEFAULT_TIME_ZONE;
  }
  if (!/^[A-Za-z0-9_+\-/]+$/.test(name)) return DEFAULT_TIME_ZONE;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** `document.cookie` assignment for a zone name. */
export function timeZoneCookie(zone: string): string {
  return `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; Path=/; Max-Age=${TIME_ZONE_COOKIE_MAX_AGE}; SameSite=Lax`;
}
