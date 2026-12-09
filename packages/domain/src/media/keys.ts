// Object keys (spec 07 D3): random, namespaced by user, never derived from content.
import type { MediaKeys } from "../ports.ts";

const USER_ID = /^[A-Za-z0-9_-]{1,128}$/;
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `u/<userId>/<token>/<size>.webp`. Throws (a bug) for an id that is not key-safe. */
export function mediaKeys(userId: string, token: string): MediaKeys {
  if (!USER_ID.test(userId)) throw new Error("User id is not safe for an object key");
  if (!TOKEN.test(token)) throw new Error("Media key token must be a lowercase UUID");
  const base = `u/${userId}/${token}`;
  return { s: `${base}/s.webp`, m: `${base}/m.webp`, l: `${base}/l.webp` };
}

/** Shape check for any key this module produced (adapters re-check before touching storage). */
export const MEDIA_KEY_PATTERN = /^u\/[A-Za-z0-9_-]{1,128}\/[0-9a-f-]{36}\/[sml]\.webp$/;
