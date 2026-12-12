import "server-only";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type MediaConfig, mediaImageOrigin, parseMediaConfig } from "@core/media";
import { z } from "zod";

/**
 * The only place that reads `process.env` (spec 06). Parsed lazily on first use, so `next build`
 * and the test suite work without any env vars; a misconfigured deployment fails on the first
 * request that needs the value, with a message naming every bad variable.
 *
 * Escape hatch: `ALLOW_UNSAFE_DB_ROLE=1` skips the production runtime-role guard
 * (`assertRuntimeRoleSafe`, see db.ts). Only for deployments that knowingly connect as a privileged
 * role (e.g. a throwaway preview pointed at `pnpm db:dev`). Never set it in real production.
 */
const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const url = z.string().trim().url();

/** The value shipped in `.env.example`. */
export const EXAMPLE_AUTH_SECRET = "change-me-to-a-long-random-string-of-32-chars-or-more";

/** True for the `.env.example` secret or anything starting with "change-me" (case-insensitive). */
export function isPlaceholderSecret(secret: string): boolean {
  const s = secret.trim();
  return s === EXAMPLE_AUTH_SECRET || s.toLowerCase().startsWith("change-me");
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /** Runtime connection (role app_user, NOSUPERUSER NOBYPASSRLS). */
    DATABASE_URL: url,
    /** Owner connection: migrations and Better Auth tables. Falls back to DATABASE_URL. */
    DATABASE_URL_MIGRATIONS: optionalString.pipe(url.optional()),
    BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters (e.g. `openssl rand -base64 32`)"),
    BETTER_AUTH_URL: url,
    /** Public origin of the dashboard / MCP endpoint, e.g. https://brain.example.com (no trailing slash needed). */
    APP_URL: url,
    GITHUB_CLIENT_ID: optionalString,
    GITHUB_CLIENT_SECRET: optionalString,
    ALLOW_UNSAFE_DB_ROLE: optionalString,
    /** Bearer secret Vercel Cron sends to `/api/cron/media-gc`; unset → that route refuses every call. */
    CRON_SECRET: optionalString.pipe(z.string().min(16, "must be at least 16 characters").optional()),
    /** Link previews (spec 08 §9): `off` never fetches a page or an image (tests, E2E, offline). */
    LINK_PREVIEWS: z.enum(["on", "off"]).default("on"),
    /**
     * Covers (2026-12-11): `off` never asks Open Library or TVmaze and shows no cover. When on, the
     * server only looks up a link; the person's browser loads the image from the provider.
     */
    COVERS: z.enum(["on", "off"]).default("on"),
    /**
     * Who may create an account: `owner` (only the first person, then sign-up closes) or `open`
     * (anyone; a hosted, multi-user deployment). Default: `owner` in production, `open` otherwise.
     */
    SIGN_UP: optionalString.pipe(z.enum(["owner", "open"]).optional()),
    /**
     * Public read-only demo (spec 09 D1): the seeded account visitors explore at `/demo`. Unset = off
     * (`/demo` is a 404, no link). While set, that account cannot sign in with a password.
     */
    DEMO_ACCOUNT_EMAIL: optionalString.pipe(
      z
        .email("must be an email address")
        .transform((v) => v.toLowerCase())
        .optional(),
    ),
  })
  .superRefine((e, ctx) => {
    // A placeholder secret in production would let anyone forge sessions, OAuth query signatures
    // and JWT-adjacent state: refuse to start (spec 04 "Fixes (E2E review)" 2b).
    if (e.NODE_ENV === "production" && isPlaceholderSecret(e.BETTER_AUTH_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message: "is a placeholder; set a random value in production (e.g. `openssl rand -base64 32`)",
      });
    }
  })
  .transform((e) => ({
    ...e,
    APP_URL: e.APP_URL.replace(/\/+$/, ""),
    BETTER_AUTH_URL: e.BETTER_AUTH_URL.replace(/\/+$/, ""),
  }));

export type Env = z.output<typeof envSchema>;

export class EnvError extends Error {
  constructor(issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "EnvError";
  }
}

/**
 * On Vercel, `APP_URL` and `BETTER_AUTH_URL` default to the project's production domain
 * (`VERCEL_PROJECT_PRODUCTION_URL`, a custom domain once you add one), so a one-click deploy needs
 * only `BETTER_AUTH_SECRET`. Set them yourself to use another origin.
 */
export function withPlatformDefaults(
  source: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const vercelHost = source.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const appUrl = source.APP_URL?.trim() || (vercelHost ? `https://${vercelHost}` : undefined);
  return { ...source, APP_URL: appUrl, BETTER_AUTH_URL: source.BETTER_AUTH_URL?.trim() || appUrl };
}

/** Pure parser (unit-testable): never echoes values, only variable names and problems. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(withPlatformDefaults(source));
  if (!result.success) {
    throw new EnvError(result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`));
  }
  return result.data;
}

let cached: Env | undefined;

/** True when `ALLOW_UNSAFE_DB_ROLE=1` switches off the production runtime-role guard. */
export function unsafeDbRoleWaived(env: Pick<Env, "NODE_ENV" | "ALLOW_UNSAFE_DB_ROLE">): boolean {
  return env.NODE_ENV === "production" && env.ALLOW_UNSAFE_DB_ROLE === "1";
}

export function getEnv(): Env {
  if (!cached) {
    cached = parseEnv(process.env);
    // Once per process (each Next server bundle has its own module instance, hence globalThis).
    const flags = globalThis as { __unsafeDbRoleWarned?: boolean };
    if (unsafeDbRoleWaived(cached) && !flags.__unsafeDbRoleWarned) {
      flags.__unsafeDbRoleWarned = true;
      console.warn(
        "[env] ALLOW_UNSAFE_DB_ROLE=1: the production runtime-role guard (assertRuntimeRoleSafe) is DISABLED. " +
          "Tenant isolation then depends on the database role you connect as; never use this in real production.",
      );
    }
  }
  return cached;
}

/** `SIGN_UP`, or its default: `owner` in production, `open` in development and tests. */
export function signUpPolicy(env: Pick<Env, "NODE_ENV" | "SIGN_UP">): "owner" | "open" {
  return env.SIGN_UP ?? (env.NODE_ENV === "production" ? "owner" : "open");
}

/**
 * Origins allowed to send cookie-authenticated media requests (upload, discard): APP_URL's and
 * BETTER_AUTH_URL's. A Vercel preview URL is not among them unless APP_URL is set for that preview.
 */
export function appOrigins(): string[] {
  const env = getEnv();
  return [...new Set([new URL(env.APP_URL).origin, new URL(env.BETTER_AUTH_URL).origin])];
}

/** True when GitHub sign-in is configured (both id and secret present). */
export function githubEnabled(env: Env): boolean {
  return env.GITHUB_CLIENT_ID !== undefined && env.GITHUB_CLIENT_SECRET !== undefined;
}

let mediaConfig: MediaConfig | undefined;

/** The repo root (the folder with pnpm-workspace.yaml) above `from`, or `from` itself. */
export function findRepoRoot(from: string): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(from);
    dir = up;
  }
}

/**
 * Media store configuration (spec 07 §7): `MEDIA_STORE=local|r2|vercel-blob`, `MEDIA_LOCAL_DIR`
 * (default `<repo>/.data/media`), `R2_*`, the Blob variables Vercel sets, `MEDIA_QUOTA_MB`. Parsed by `@core/media` on first use; a missing or
 * malformed R2 variable fails the first request that needs media, naming the variable (never a value).
 */
export function getMediaConfig(): MediaConfig {
  if (!mediaConfig) {
    mediaConfig = parseMediaConfig(process.env, findRepoRoot(process.cwd()));
    const flags = globalThis as { __localMediaWarned?: boolean };
    if (mediaConfig.store === "local" && getEnv().NODE_ENV === "production" && !flags.__localMediaWarned) {
      flags.__localMediaWarned = true;
      console.warn(
        "[media] MEDIA_STORE=local in production: photos are written to the server's disk, which serverless " +
          "hosts discard. Fine on a server with a persistent disk; on Vercel, connect a private Blob store or set MEDIA_STORE=r2 (docs/self-hosting.md).",
      );
    }
  }
  return mediaConfig;
}

/** The R2 origin images are redirected to, for CSP `img-src` (undefined for the local store). */
export function getMediaImageOrigin(): string | undefined {
  return mediaImageOrigin(getMediaConfig());
}
