import type { NextConfig } from "next";

/**
 * The R2 origin photos are redirected to (spec 07 §4.3), from the same variables `@core/media` parses:
 * `https://<bucket>.<account>.r2.cloudflarestorage.com`, or undefined for the local store (or a
 * malformed R2 config, which fails on the first media request anyway). Kept dependency-free: the
 * config must not load sharp. `packages/media` tests that it matches `r2Origin`.
 */
export function mediaImgSrc(env: Record<string, string | undefined>): string | undefined {
  if (env.MEDIA_STORE?.trim() !== "r2") return undefined;
  const account = env.R2_ACCOUNT_ID?.trim() ?? "";
  const bucket = env.R2_BUCKET?.trim() ?? "";
  if (!/^[0-9a-f]{32}$/.test(account) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) return undefined;
  return `https://${bucket}.${account}.r2.cloudflarestorage.com`;
}

/**
 * Security headers on every route (spec 04 "Fixes (E2E review)" 2a). `form-action 'self'` is safe for
 * the OAuth flow: sign-in, sign-up and consent submit via fetch (Better Auth client) and follow the
 * `{ redirect, url }` answer with `window.location`, which form-action does not govern; the only
 * real form submissions are same-origin server actions and the GET search box.
 * `img-src` (uploads, spec 07): our own origin (`/media/<id>`, which redirects to R2 or streams the
 * local file), `data:`, the upload preview's `blob:` URLs, and exactly the one R2 bucket host when
 * MEDIA_STORE=r2. Read at build/start: changing the R2 variables needs a redeploy.
 * Covers (2026-12-11) load from the providers: Open Library (which redirects to archive.org) and
 * TVmaze. Pages send no referrer to them (`referrerPolicy="no-referrer"` on each cover).
 */
/** Image hosts of the cover providers (Open Library's covers redirect to archive.org). */
export const COVER_IMG_SRC =
  "https://covers.openlibrary.org https://archive.org https://*.archive.org https://static.tvmaze.com";

export function securityHeaders(env: Record<string, string | undefined>): { key: string; value: string }[] {
  const media = mediaImgSrc(env);
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Content-Security-Policy",
      value: `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; img-src 'self' data: blob: ${COVER_IMG_SRC}${media ? ` ${media}` : ""}`,
    },
    { key: "X-Frame-Options", value: "DENY" },
  ];
}

export const SECURITY_HEADERS = securityHeaders(process.env);

/**
 * Better Auth's session cookie, plain (http) and with the `__Secure-` prefix it adds over https.
 * `sign-up.test.ts` checks these against Better Auth itself, so a `cookiePrefix` can't silently break
 * the landing rewrite below.
 */
export const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
] as const;

const nextConfig: NextConfig = {
  // Separate build output for the Playwright run (`pnpm e2e` sets NEXT_DIST_DIR=.next-e2e) so it never
  // touches the `.next` of a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  transpilePackages: ["@core/domain", "@core/packs", "@core/db", "@core/media"],
  // Native / WASM / dynamic-require drivers: load them from node_modules at runtime instead of
  // bundling (PGlite ships a WASM payload; pg and ws use optional native deps).
  // sharp (photo uploads, spec 07) is a native module too.
  serverExternalPackages: ["@electric-sql/pglite", "pg", "ws", "sharp"],
  // The image optimizer is not used: uploaded photos are stored in three sizes and drawn with a plain
  // <img srcset> from /media/<id> (spec 07). Empty patterns: /_next/image serves nothing.
  images: { localPatterns: [], remotePatterns: [] },
  // Agent guidance lives in the root CLAUDE.md and in executable checks (tooling/repo-checks); stop
  // `next dev` from (re)writing a managed apps/web/AGENTS.md.
  agentRules: false,
  // `cacheComponents` / `partialPrefetching` stay off on purpose: every dashboard page renders per
  // user and per session (force-dynamic, read-only demo, time zone cookie). Turning either on is a
  // deliberate review of what may be cached, not a version-upgrade default.
  experimental: {
    optimizePackageImports: ["lucide-react", "@base-ui/react"],
    agentUpgrade: false,
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // A visitor without a session cookie at `/` sees the landing page. It exists only on a server with
  // the demo on; everywhere else it sends the visitor to sign-in, as `/` always did. A stale cookie
  // falls through to the dashboard, which redirects (to the landing page on a showcase).
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/",
          missing: SESSION_COOKIE_NAMES.map((key) => ({ type: "cookie" as const, key })),
          destination: "/welcome",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
