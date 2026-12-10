import "server-only";
import { mcp } from "@better-auth/mcp";
import { authSchema, type Db } from "@core/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins";
import { getAuthDb } from "./db.ts";
import { demoAuth } from "./demo/auth-plugin.ts";
import { getEnv, githubEnabled } from "./env.ts";

/**
 * Better Auth (spec 04 §1, §5). Mirrors `packages/db/scripts/auth-schema.config.ts`: the same
 * schema-affecting plugins (jwt + mcp) — regenerate the auth schema if this list changes.
 *
 * `mcp()` from `@better-auth/mcp` (= `@better-auth/oauth-provider` preconfigured for MCP) makes this
 * app an OAuth 2.1 authorization server: dynamic client registration, PKCE, JWT access tokens
 * audience-bound to `<APP_URL>/api/mcp`, RFC 8414 / RFC 9728 discovery. `nextCookies()` must stay
 * last so Server Actions can set the session cookie.
 */
export const MCP_ROUTE_PATH = "/api/mcp";
export const SIGN_IN_PATH = "/sign-in";
export const CONSENT_PATH = "/oauth/consent";
/** 15 minutes: the window in which a revoked grant's access token still works. */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

export interface AuthConfig {
  /** Owner/auth connection (Better Auth tables are off-limits to app_user). */
  db: Db;
  secret: string;
  /** Origin Better Auth is served from (its basePath `/api/auth` is appended by Better Auth). */
  baseURL: string;
  /** Public app origin; the MCP resource is `${appUrl}/api/mcp`. */
  appUrl: string;
  github?: { clientId: string; clientSecret: string };
  /** `DEMO_ACCOUNT_EMAIL` (spec 09): the account visitors explore read-only; undefined = demo off. */
  demoEmail?: string;
}

export function mcpResourceUrl(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, "")}${MCP_ROUTE_PATH}`;
}

export function createAuth(config: AuthConfig) {
  return betterAuth({
    appName: "Kibako",
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: [config.appUrl],
    // Better Auth skips its Origin/CSRF check when it detects a test runner (NODE_ENV=test /
    // VITEST). Pin it on so tests exercise the production behaviour: a cookie-carrying POST from an
    // origin outside `trustedOrigins` → 403 INVALID_ORIGIN (spec 04 "Fixes (E2E review)" 2e).
    advanced: { disableOriginCheck: false },
    database: drizzleAdapter(config.db, { provider: "pg", schema: authSchema }),
    emailAndPassword: { enabled: true },
    socialProviders: config.github ? { github: config.github } : {},
    session: {
      // Spec 09 D2: the public demo's read-only marker. `input: false`: no endpoint body can set or
      // clear it; only the demo plugin (server-only) and its session hook do.
      additionalFields: {
        readOnly: { type: "boolean", required: true, defaultValue: false, input: false },
      },
    },
    plugins: [
      jwt(),
      mcp({
        loginPage: SIGN_IN_PATH,
        consentPage: CONSENT_PATH,
        resource: mcpResourceUrl(config.appUrl),
        // DCR is off by default in mcp(); MCP clients (Claude, Cursor, …) register themselves
        // without an initial access token, so both flags are required.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Every MCP token must act for a signed-in user (`sub` = user id): no client_credentials.
        grantTypes: ["authorization_code", "refresh_token"],
        // Native MCP clients (Cursor, older Claude Code, …) register loopback http redirect URIs
        // without `application_type`; "infer" treats those as native while any non-loopback http
        // URI still makes the client `web` and is rejected (spec 04 "Fixes (E2E review)" 3a).
        clientRegistrationDefaultApplicationType: "infer",
        // Short-lived JWT access tokens: they are verified offline (JWKS) and cannot be revoked, so
        // the lifetime is the revocation window. Refresh tokens keep the plugin default (30 days).
        accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
      }),
      demoAuth({ demoEmail: config.demoEmail, consentPath: CONSENT_PATH }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let auth: Auth | undefined;

/** The app's Better Auth instance (lazy: env is parsed on first use, not at import/build time). */
export function getAuth(): Auth {
  if (!auth) {
    const env = getEnv();
    auth = createAuth({
      db: getAuthDb(),
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      appUrl: env.APP_URL,
      demoEmail: env.DEMO_ACCOUNT_EMAIL,
      ...(githubEnabled(env) && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
        : {}),
    });
  }
  return auth;
}
