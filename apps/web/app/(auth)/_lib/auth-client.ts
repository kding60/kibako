import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/**
 * Browser Better Auth client (same origin, /api/auth). `oauthProviderClient()` forwards the signed
 * OAuth query of the current page (MCP client authorization in progress) with sign-in / sign-up /
 * consent requests, so Better Auth can resume the authorization and answer `{ redirect, url }`.
 * `passkeyClient()`: passkey sign-in and the passkeys section of Settings.
 */
export const authClient = createAuthClient({ plugins: [oauthProviderClient(), passkeyClient()] });

/** Follows a Better Auth `{ redirect: true, url }` answer; returns false when there is none. */
export function followAuthRedirect(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const { redirect, url } = data as { redirect?: unknown; url?: unknown };
  if (redirect !== true || typeof url !== "string" || url === "") return false;
  window.location.assign(url);
  return true;
}
