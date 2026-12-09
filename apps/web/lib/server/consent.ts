// Pure helpers for the OAuth consent page (spec 04 "Fixes (E2E review)" 2c). Kept free of Next and
// env access so they are unit-testable; the page binds them to the request and BETTER_AUTH_SECRET.
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { toQueryString } from "@/app/(auth)/_lib/query";
import { sanitizeClientName } from "@/lib/mcp/tools";

/** Longest client name shown on the consent screen (DCR names are attacker-chosen). */
export const CONSENT_NAME_MAX = 40;

/**
 * Verifies the signature + expiry Better Auth put on the authorization query before the page shows
 * anything derived from it (client id, scopes, redirect URI). Any failure → false.
 */
export async function verifyConsentQuery(
  params: Record<string, string | string[] | undefined>,
  secret: string,
): Promise<boolean> {
  try {
    return await verifyOAuthQueryParams(toQueryString(params).replace(/^\?/, ""), secret);
  } catch {
    return false;
  }
}

/** Display-safe, short client name (control chars stripped, whitespace collapsed, ≤ 40 chars). */
export function consentClientName(name: unknown): string | null {
  const clean = sanitizeClientName(name);
  if (clean === null) return null;
  return clean.length > CONSENT_NAME_MAX ? `${clean.slice(0, CONSENT_NAME_MAX - 1).trimEnd()}…` : clean;
}

/** Scheme + host of the redirect URI (what the user must recognise), or null if unparsable. */
export function redirectTarget(uri: string | undefined): { origin: string; host: string } | null {
  if (!uri) return null;
  try {
    const u = new URL(uri);
    if (!u.host) return null;
    return { origin: `${u.protocol}//${u.host}`, host: u.host };
  } catch {
    return null;
  }
}
