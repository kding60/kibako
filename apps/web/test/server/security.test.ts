// Security fixes from the E2E review (spec 04 "Fixes (E2E review)"): response headers, env guards,
// consent-page helpers, DCR redirect-URI policy, the Origin check on cookie requests and the
// access-token lifetime. Better Auth runs on PGlite like in mcp-route.test.ts.

import { createTestDb, type TestDb } from "@core/db/testing";
import { r2Origin } from "@core/media";
import { makeSignature } from "better-auth/crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ACCESS_TOKEN_TTL_SECONDS, type Auth, createAuth } from "@/lib/server/auth";
import {
  CONSENT_NAME_MAX,
  consentClientName,
  redirectTarget,
  verifyConsentQuery,
} from "@/lib/server/consent";
import {
  EnvError,
  EXAMPLE_AUTH_SECRET,
  isPlaceholderSecret,
  parseEnv,
  unsafeDbRoleWaived,
} from "@/lib/server/env";
import { authApiRoutes } from "@/lib/server/oauth-routes";
import nextConfig, { COVER_IMG_SRC, mediaImgSrc, SECURITY_HEADERS, securityHeaders } from "../../next.config";

const ORIGIN = "http://localhost:3000";
const ISSUER = `${ORIGIN}/api/auth`;
const SECRET = "test-secret-".padEnd(48, "x");

describe("security headers (next.config headers())", () => {
  it("applies nosniff, referrer policy, CSP and frame denial to every route", async () => {
    const rules = await nextConfig.headers?.();
    expect(rules).toEqual([{ source: "/:path*", headers: SECURITY_HEADERS }]);
    const byKey = Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key, h.value]));
    expect(byKey).toEqual({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Security-Policy": `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; img-src 'self' data: blob: ${COVER_IMG_SRC}`,
      "X-Frame-Options": "DENY",
    });
  });

  it("img-src adds exactly the one R2 bucket host when MEDIA_STORE=r2 (spec 07 §4.3)", () => {
    const account = "0123456789abcdef0123456789abcdef";
    const r2 = { MEDIA_STORE: "r2", R2_ACCOUNT_ID: account, R2_BUCKET: "brain-photos" };
    const csp = (env: Record<string, string | undefined>) =>
      securityHeaders(env).find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(
      csp(r2).endsWith(
        `img-src 'self' data: blob: ${COVER_IMG_SRC} https://brain-photos.${account}.r2.cloudflarestorage.com`,
      ),
    ).toBe(true);
    // The same host the adapter redirects to.
    expect(mediaImgSrc(r2)).toBe(r2Origin(account, "brain-photos"));
    // Local store, or a malformed R2 config (which fails on the first media request): no host.
    expect(mediaImgSrc({})).toBeUndefined();
    expect(mediaImgSrc({ ...r2, MEDIA_STORE: "local" })).toBeUndefined();
    expect(mediaImgSrc({ ...r2, R2_BUCKET: "evil.com/x" })).toBeUndefined();
    expect(mediaImgSrc({ ...r2, R2_ACCOUNT_ID: "*" })).toBeUndefined();
    expect(
      csp({ ...r2, R2_BUCKET: "Bad Bucket" }).endsWith(`img-src 'self' data: blob: ${COVER_IMG_SRC}`),
    ).toBe(true);
  });

  it("img-src names exactly the cover providers' image hosts, over https", () => {
    expect(COVER_IMG_SRC.split(" ")).toEqual([
      "https://covers.openlibrary.org",
      "https://archive.org",
      "https://*.archive.org",
      "https://static.tvmaze.com",
    ]);
  });

  it("the image optimizer serves nothing: photos are stored sizes behind /media (spec 07)", () => {
    expect(nextConfig.images).toEqual({ localPatterns: [], remotePatterns: [] });
    expect(nextConfig.serverExternalPackages).toContain("sharp");
  });
});

describe("env guards", () => {
  const base = {
    DATABASE_URL: "postgres://app_user:pw@127.0.0.1:5433/postgres",
    BETTER_AUTH_URL: "https://brain.example.com",
    APP_URL: "https://brain.example.com",
  };

  it("rejects placeholder secrets in production only, without echoing them", () => {
    expect(isPlaceholderSecret(EXAMPLE_AUTH_SECRET)).toBe(true);
    expect(isPlaceholderSecret("Change-Me-please-this-is-long-enough-1234")).toBe(true);
    expect(isPlaceholderSecret("s".repeat(40))).toBe(false);
    for (const secret of [EXAMPLE_AUTH_SECRET, "change-me".padEnd(40, "!")]) {
      expect(() => parseEnv({ ...base, NODE_ENV: "production", BETTER_AUTH_SECRET: secret })).toThrow(
        EnvError,
      );
      try {
        parseEnv({ ...base, NODE_ENV: "production", BETTER_AUTH_SECRET: secret });
      } catch (error) {
        expect((error as Error).message).toMatch(/BETTER_AUTH_SECRET: is a placeholder/);
        expect((error as Error).message).not.toContain(secret);
      }
    }
    // Development keeps working with the example file as is.
    expect(parseEnv({ ...base, BETTER_AUTH_SECRET: EXAMPLE_AUTH_SECRET }).BETTER_AUTH_SECRET).toBe(
      EXAMPLE_AUTH_SECRET,
    );
    expect(parseEnv({ ...base, NODE_ENV: "production", BETTER_AUTH_SECRET: "r".repeat(40) }).NODE_ENV).toBe(
      "production",
    );
  });

  it("reports when ALLOW_UNSAFE_DB_ROLE=1 waives the production role guard", async () => {
    expect(unsafeDbRoleWaived({ NODE_ENV: "production", ALLOW_UNSAFE_DB_ROLE: "1" })).toBe(true);
    expect(unsafeDbRoleWaived({ NODE_ENV: "production", ALLOW_UNSAFE_DB_ROLE: undefined })).toBe(false);
    expect(unsafeDbRoleWaived({ NODE_ENV: "development", ALLOW_UNSAFE_DB_ROLE: "1" })).toBe(false);

    vi.resetModules();
    delete (globalThis as { __unsafeDbRoleWarned?: boolean }).__unsafeDbRoleWarned;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_UNSAFE_DB_ROLE", "1");
    vi.stubEnv("DATABASE_URL", base.DATABASE_URL);
    vi.stubEnv("BETTER_AUTH_URL", base.BETTER_AUTH_URL);
    vi.stubEnv("APP_URL", base.APP_URL);
    vi.stubEnv("BETTER_AUTH_SECRET", "r".repeat(40));
    try {
      const { getEnv } = await import("@/lib/server/env");
      getEnv();
      getEnv();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toMatch(/ALLOW_UNSAFE_DB_ROLE=1.*DISABLED/);
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
  });
});

/** Signs like Better Auth: HMAC over the key-sorted query (without `sig`). */
function signQuery(query: URLSearchParams): Promise<string> {
  const sorted = new URLSearchParams([...query.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return makeSignature(sorted.toString(), SECRET);
}

describe("consent page helpers", () => {
  it("verifies the signed OAuth query and rejects tampering / expiry", async () => {
    const exp = Math.floor(Date.now() / 1000) + 600;
    const query = new URLSearchParams({
      response_type: "code",
      client_id: "abc",
      redirect_uri: "http://localhost:53682/callback",
      scope: "openid",
      exp: String(exp),
    });
    const sig = await signQuery(query);
    const params = { ...Object.fromEntries(query), sig };
    expect(await verifyConsentQuery(params, SECRET)).toBe(true);
    expect(await verifyConsentQuery({ ...params, redirect_uri: "https://evil.example/cb" }, SECRET)).toBe(
      false,
    );
    expect(await verifyConsentQuery(params, "another-secret".padEnd(48, "y"))).toBe(false);
    expect(await verifyConsentQuery({ ...params, sig: undefined }, SECRET)).toBe(false);

    const expired = new URLSearchParams(query);
    expired.set("exp", String(Math.floor(Date.now() / 1000) - 10));
    const expiredSig = await signQuery(expired);
    expect(await verifyConsentQuery({ ...Object.fromEntries(expired), sig: expiredSig }, SECRET)).toBe(false);
  });

  it("sanitizes and truncates the client name; extracts the redirect origin", () => {
    expect(consentClientName("  Claude\u0000\n Code  ")).toBe("Claude Code");
    expect(consentClientName("\u0007 ")).toBeNull();
    expect(consentClientName(42)).toBeNull();
    const long = consentClientName("A".repeat(200));
    expect(long).toHaveLength(CONSENT_NAME_MAX);
    expect(long?.endsWith("…")).toBe(true);

    expect(redirectTarget("http://localhost:53682/callback?x=1")).toEqual({
      origin: "http://localhost:53682",
      host: "localhost:53682",
    });
    expect(redirectTarget("cursor://anysphere.cursor-mcp/oauth")).toMatchObject({
      host: "anysphere.cursor-mcp",
    });
    expect(redirectTarget("not a url")).toBeNull();
    expect(redirectTarget(undefined)).toBeNull();
  });
});

describe("Better Auth hardening (PGlite)", () => {
  let t: TestDb;
  let auth: Auth;

  beforeAll(async () => {
    t = await createTestDb();
    auth = createAuth({ db: t.ownerDb, secret: SECRET, baseURL: ORIGIN, appUrl: ORIGIN });
  });
  afterAll(async () => {
    await t.close();
  });

  function register(body: Record<string, unknown>, headers: Record<string, string> = {}) {
    return authApiRoutes(auth).POST(
      new Request(`${ISSUER}/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
    );
  }

  describe("DCR redirect URIs without application_type", () => {
    it("accepts a loopback http redirect URI (inferred native client) → 201", async () => {
      const res = await register({
        client_name: "QA",
        redirect_uris: ["http://localhost:53682/callback"],
        token_endpoint_auth_method: "none",
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ client_id: expect.any(String), client_name: "QA" });
      for (const uri of ["http://127.0.0.1:33418/cb", "http://[::1]:8080/cb"]) {
        expect(
          (await register({ redirect_uris: [uri], token_endpoint_auth_method: "none" })).status,
          uri,
        ).toBe(201);
      }
    });

    it("rejects a non-loopback http redirect URI → 400", async () => {
      const res = await register({
        client_name: "Evil",
        redirect_uris: ["http://evil.example/callback"],
        token_endpoint_auth_method: "none",
      });
      expect(res.status).toBe(400);
      // Mixing a loopback URI in does not smuggle the plain-http one through.
      const mixed = await register({
        redirect_uris: ["http://localhost:1234/cb", "http://evil.example/callback"],
        token_endpoint_auth_method: "none",
      });
      expect(mixed.status).toBe(400);
    });

    it("accepts an https redirect URI → 201", async () => {
      const res = await register({
        client_name: "Claude",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        token_endpoint_auth_method: "none",
      });
      expect(res.status).toBe(201);
    });
  });

  describe("Origin check on cookie-carrying requests (CSRF)", () => {
    let cookie: string;

    beforeAll(async () => {
      const res = await auth.api.signUpEmail({
        body: { name: "Origin Tester", email: "origin@example.com", password: "correct-horse-battery" },
        asResponse: true,
      });
      cookie = res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      expect(cookie).toMatch(/session_token=/);
    });

    const client = {
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      token_endpoint_auth_method: "none",
    };

    it("DCR with the session cookie from a foreign Origin → 403", async () => {
      const res = await register(client, { cookie, origin: "https://evil.example" });
      expect(res.status).toBe(403);
    });

    it("DCR with the session cookie and no Origin/Referer → 403", async () => {
      const res = await register(client, { cookie });
      expect(res.status).toBe(403);
    });

    it("DCR with the session cookie from the app's own origin is allowed", async () => {
      const res = await register(client, { cookie, origin: ORIGIN });
      expect(res.status).toBe(201);
    });

    it("cookie-less DCR from any origin (what MCP clients do) is allowed", async () => {
      const res = await register(client, { origin: "https://some-mcp-client.example" });
      expect(res.status).toBe(201);
    });
  });

  it("access tokens live 15 minutes", () => {
    const provider = auth.options.plugins?.find((p) => p.id === "oauth-provider") as
      | { options?: { accessTokenExpiresIn?: number; refreshTokenExpiresIn?: number } }
      | undefined;
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(provider?.options?.accessTokenExpiresIn).toBe(900);
    expect(provider?.options?.refreshTokenExpiresIn).toBe(30 * 24 * 3600); // plugin default, unchanged
  });
});
