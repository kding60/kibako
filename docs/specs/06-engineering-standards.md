# 06 — Engineering Standards, Testing & Review Gates

## Conventions

- TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes: false`. No `any` (use `unknown` + Zod). ESM everywhere.
- Biome for lint + format; `pnpm check` = biome + `tsc --noEmit` across workspaces + tests.
- Naming: files kebab-case; types PascalCase; DB columns snake_case, TS camelCase; MCP tool params snake_case (agent-facing).
- Errors: expected failures are `Result` values (spec 03 §4); exceptions are bugs/infra. Never leak SQL/stack traces to clients.
- Env access only through `apps/web/lib/server/env.ts` (Zod-parsed): `DATABASE_URL`, `DATABASE_URL_MIGRATIONS?`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `APP_URL`, `GITHUB_CLIENT_ID?`, `GITHUB_CLIENT_SECRET?`, `LINK_PREVIEWS?` (`on` | `off`, default `on`; spec 08); media (2026-12-08, spec 07 §7) `MEDIA_STORE?`, `MEDIA_LOCAL_DIR?`, `R2_ACCOUNT_ID?`, `R2_ACCESS_KEY_ID?`, `R2_SECRET_ACCESS_KEY?`, `R2_BUCKET?`, `MEDIA_QUOTA_MB?`, parsed by `@core/media` `parseMediaConfig` (errors name variables, never values). Exception: `next.config.ts` reads `MEDIA_STORE` / `R2_ACCOUNT_ID` / `R2_BUCKET` for the CSP host (it cannot import server modules). `.env.example` committed; `.env*` gitignored.
- No secrets in code or tests. Test users are seeded directly in DB.
- Fonts are npm dependencies bundled at build time (`@fontsource-variable/newsreader`, `@fontsource-variable/source-sans-3`, both OFL). Never load fonts, images or scripts from a CDN at runtime (spec 05 "second polish pass"). Images are same-origin only, enforced by the CSP's `img-src 'self' data: blob:`, except uploaded photos redirected to the one private R2 bucket host the CSP names (spec 07, 2026-12-08).
- Dependencies (2026-12-08): `@core/media` adds `sharp` 0.35.6 and `aws4fetch` 1.0.20 (owner-approved); nothing else without asking.
- Dependencies (2026-12-08, link previews, spec 08 L10): `@core/media` adds `parse5` 8.1.1, the WHATWG-conformant HTML parser jsdom already pulls in (one transitive dependency, `entities`; no new packages in the lockfile). Justification: hostile HTML must be tokenized the way a browser does (raw-text elements, attribute quoting, comments); a hand-written tokenizer would get those wrong. Adapter only; all extraction rules are pure domain code. Owner sign-off pending.
- Outbound HTTP (2026-12-08, spec 08 §4): only through `@core/media` `createSafeLinkFetcher` (http/https on 80/443, DNS through c-ares rather than the threadpool-bound `dns.lookup`, vetted and pinned addresses, manual redirects ≤ 3, 5 s, 1 MB HTML, no cookies or auth). `LINK_PREVIEWS=off` disables it. Tests never use the network: the fetcher takes injected DNS and transport.
- Keep modules small and single-purpose; prefer pure functions in domain; dependency injection via constructor params (no service locator / globals except the composition root).

## Test pyramid

| Layer                           | Where                       | Runs against                                 |
| ------------------------------- | --------------------------- | -------------------------------------------- |
| Unit (pure)                     | `packages/domain/test`      | nothing (InMemoryUnitOfWork)                 |
| Repo contract + RLS integration | `packages/db/test`          | PGlite as `app_user`                         |
| Service integration             | `packages/db/test/services` | real domain services + Drizzle UoW on PGlite |
| MCP contract                    | `apps/web/test/mcp`         | in-memory MCP transport + PGlite             |
| Media adapters                  | `packages/media/test`       | real sharp; local store on a temp dir; R2 against a mocked `fetch` (live round trip only with `R2_*` set) |
| Component                       | `apps/web/test/components`  | jsdom                                        |
| E2E smoke                       | `apps/web/e2e` (M5)         | `pnpm e2e`: own `db:dev` (scratch) + `next build && next start` (port 3210) |

`pnpm test` must pass from a clean checkout with no network beyond package install and no env vars set. Tests are deterministic (injected Clock/IdGenerator where order matters).

## Definition of done (per milestone)

1. Spec behaviors implemented; deviations recorded in the relevant spec under a "Deviations" heading with rationale.
2. `pnpm check` green.
3. Tests listed in the spec exist and meaningfully assert behavior (not snapshots of everything).
4. Reviewer gate passed (below).

## Reviewer gate checklist

- **Spec conformance**: every MUST in the milestone's spec section; tool/route names and shapes exact.
- **Architecture**: dependency direction (domain ← db, domain ← web); no business logic in MCP tools / server actions / components; no repo use outside `forTenant`; no Drizzle types leaking from `@core/db`.
- **Security**: RLS + FORCE on every app table; runtime role non-bypass; app-level userId filter; Zod at every boundary; XSS (markdown, links, MCP HTML escaping); prototype-pollution guards in merge/path utils; auth on every server action and the MCP route; no data leaks in errors.
- **Correctness**: write-policy truth table, merge-patch semantics, revision written for every state change, transactions atomic, pending approval re-merges on current data.
- **Tests**: cover failure paths and isolation; would fail if the behavior regressed.

## Addition (2026-12-08): public demo (spec 09)

- Env: `DEMO_ACCOUNT_EMAIL` (optional, an email, lower-cased in `env.ts`). Unset = no demo.
- A new server action or mutating route handler must be added to the tables in `apps/web/test/server/demo-read-only.test.ts` (refused, or exempt with a reason); the test discovers them from the source tree and fails otherwise. A new domain service method or repo method is refused for read-only principals until it is added to the read allowlists in `packages/domain/src/access/read-only.ts`.
- Reviewer checklist addition: no write in a read path (the read-only repos throw on it), and a new write control in the UI goes through `useDemo()`.
