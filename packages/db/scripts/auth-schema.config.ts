/**
 * Minimal Better Auth config used ONLY to generate `src/schema/auth.ts` with the Better Auth CLI
 * (`pnpm --filter @core/db auth:generate`). It must list the same schema-affecting plugins as the
 * real runtime config in `apps/web/lib/server/auth.ts` (M4a mirrors this file):
 *
 *  - core: user, session, account, verification
 *  - jwt(): jwks (the MCP/OAuth provider signs JWT access tokens + publishes JWKS)
 *  - mcp() from @better-auth/mcp (= @better-auth/oauth-provider configured for MCP):
 *    oauth_client, oauth_refresh_token, oauth_access_token, oauth_consent
 *  - session.additionalFields.readOnly (spec 09 D2): the public demo's read-only marker
 *  - passkey() from @better-auth/passkey: passkey
 *
 * No database connection is needed: the CLI is invoked with `--adapter drizzle --dialect postgresql`.
 * Runtime-only options (login/consent pages, resource URL, DCR flags) do not change the schema; the
 * values here are placeholders.
 */
import { mcp } from "@better-auth/mcp";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";

export const auth = betterAuth({
  secret: "schema-generation-only-not-a-secret-000000",
  baseURL: "http://localhost:3000",
  emailAndPassword: { enabled: true },
  session: {
    additionalFields: {
      readOnly: { type: "boolean", required: true, defaultValue: false, input: false },
    },
  },
  plugins: [
    jwt(),
    passkey(),
    mcp({
      loginPage: "/sign-in",
      consentPage: "/oauth/consent",
      resource: "http://localhost:3000/api/mcp",
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
    }),
  ],
});
