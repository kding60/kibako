// Unit tests for env parsing, the runtime-role guard wiring and small route helpers.
import type { TenantRepos, UnitOfWork } from "@core/domain";
import { describe, expect, it, vi } from "vitest";
import { isOAuthRedirect, toQueryString } from "@/app/(auth)/_lib/query";
import { GuardedUnitOfWork, shouldAssertRuntimeRole } from "@/lib/server/db";
import { EnvError, githubEnabled, parseEnv } from "@/lib/server/env";
import { isPublicOAuthPath } from "@/lib/server/oauth-routes";

const valid = {
  DATABASE_URL: "postgres://app_user:pw@127.0.0.1:5433/postgres",
  BETTER_AUTH_SECRET: "s".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000/",
  APP_URL: "https://brain.example.com/",
};

describe("parseEnv", () => {
  it("parses a minimal environment, normalizing URLs and blank optionals", () => {
    const env = parseEnv({ ...valid, GITHUB_CLIENT_ID: "", DATABASE_URL_MIGRATIONS: " " });
    expect(env).toMatchObject({
      NODE_ENV: "development",
      APP_URL: "https://brain.example.com",
      BETTER_AUTH_URL: "http://localhost:3000",
      DATABASE_URL_MIGRATIONS: undefined,
      GITHUB_CLIENT_ID: undefined,
    });
    expect(githubEnabled(env)).toBe(false);
    expect(
      githubEnabled(parseEnv({ ...valid, GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" })),
    ).toBe(true);
  });

  it("on Vercel, APP_URL and BETTER_AUTH_URL default to the production domain; explicit values win", () => {
    const { APP_URL: _a, BETTER_AUTH_URL: _b, ...rest } = valid;
    const env = parseEnv({ ...rest, VERCEL_PROJECT_PRODUCTION_URL: "kibako-me.vercel.app" });
    expect(env.APP_URL).toBe("https://kibako-me.vercel.app");
    expect(env.BETTER_AUTH_URL).toBe("https://kibako-me.vercel.app");
    const own = parseEnv({ ...valid, VERCEL_PROJECT_PRODUCTION_URL: "kibako-me.vercel.app" });
    expect(own.APP_URL).toBe("https://brain.example.com");
    expect(own.BETTER_AUTH_URL).toBe("http://localhost:3000");
    expect(() => parseEnv(rest)).toThrow(/APP_URL/);
  });

  it("LINK_PREVIEWS: on by default, off to never fetch, anything else refused (spec 08 §9)", () => {
    expect(parseEnv(valid).LINK_PREVIEWS).toBe("on");
    expect(parseEnv({ ...valid, LINK_PREVIEWS: "off" }).LINK_PREVIEWS).toBe("off");
    expect(() => parseEnv({ ...valid, LINK_PREVIEWS: "maybe" })).toThrow(/LINK_PREVIEWS/);
  });

  it("names every invalid variable without echoing values", () => {
    const attempt = () =>
      parseEnv({
        ...valid,
        BETTER_AUTH_SECRET: "short-secret-value",
        APP_URL: "not a url",
        DATABASE_URL: undefined,
      });
    expect(attempt).toThrow(EnvError);
    try {
      attempt();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toMatch(/BETTER_AUTH_SECRET/);
      expect(message).toMatch(/APP_URL/);
      expect(message).toMatch(/DATABASE_URL/);
      expect(message).not.toContain("short-secret-value");
    }
  });
});

describe("runtime-role guard", () => {
  it("runs in production with open sign-up only, unless explicitly waived", () => {
    const open = { SIGN_UP: "open" as const };
    expect(
      shouldAssertRuntimeRole({ NODE_ENV: "production", ALLOW_UNSAFE_DB_ROLE: undefined, ...open }),
    ).toBe(true);
    expect(shouldAssertRuntimeRole({ NODE_ENV: "production", ALLOW_UNSAFE_DB_ROLE: "1", ...open })).toBe(
      false,
    );
    expect(shouldAssertRuntimeRole({ NODE_ENV: "production", ALLOW_UNSAFE_DB_ROLE: "true", ...open })).toBe(
      true,
    );
    expect(
      shouldAssertRuntimeRole({ NODE_ENV: "development", ALLOW_UNSAFE_DB_ROLE: undefined, ...open }),
    ).toBe(false);
    // A single-owner install (the production default) may connect as the database owner.
    expect(
      shouldAssertRuntimeRole({
        NODE_ENV: "production",
        ALLOW_UNSAFE_DB_ROLE: undefined,
        SIGN_UP: undefined,
      }),
    ).toBe(false);
    expect(
      shouldAssertRuntimeRole({ NODE_ENV: "production", ALLOW_UNSAFE_DB_ROLE: undefined, SIGN_UP: "owner" }),
    ).toBe(false);
  });

  it("GuardedUnitOfWork awaits the guard before every tenant transaction and fails closed", async () => {
    const inner: UnitOfWork = { forTenant: vi.fn(async (_u, fn) => fn({} as TenantRepos)) };
    const ok = new GuardedUnitOfWork(inner, () => Promise.resolve());
    await expect(ok.forTenant("u1", async () => 42)).resolves.toBe(42);

    const unsafe = new GuardedUnitOfWork(inner, () => Promise.reject(new Error("superuser")));
    await expect(unsafe.forTenant("u1", async () => 42)).rejects.toThrow("superuser");
    expect(inner.forTenant).toHaveBeenCalledTimes(1);
  });
});

describe("route helpers", () => {
  it("public OAuth paths get CORS; cookie endpoints do not", () => {
    for (const p of [
      "/api/auth/oauth2/token",
      "/api/auth/oauth2/register",
      "/api/auth/jwks",
      "/api/auth/.well-known/openid-configuration",
    ]) {
      expect(isPublicOAuthPath(p), p).toBe(true);
    }
    for (const p of [
      "/api/auth/get-session",
      "/api/auth/sign-in/email",
      "/api/auth/oauth2/consent",
      "/api/auth/oauth2/authorize",
    ]) {
      expect(isPublicOAuthPath(p), p).toBe(false);
    }
  });

  it("auth pages keep the signed OAuth query when linking between sign-in and sign-up", () => {
    expect(
      toQueryString({
        client_id: "c",
        scope: "openid email",
        sig: "x",
        ba_param: ["a", "b"],
        none: undefined,
      }),
    ).toBe("?client_id=c&scope=openid+email&sig=x&ba_param=a&ba_param=b");
    expect(toQueryString({})).toBe("");
    expect(isOAuthRedirect({ client_id: "c", sig: "x" })).toBe(true);
    expect(isOAuthRedirect({ client_id: "c" })).toBe(false);
  });
});
