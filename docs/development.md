# Developing Kibako

Everything you need to run, test and change Kibako locally. For how the pieces fit together, read [architecture.md](architecture.md) first.

## Setup

Requires Node 22 or later and pnpm 9. There is no Docker: the local database is PGlite, served over the Postgres wire protocol.

```bash
pnpm install
pnpm db:dev                              # terminal 1: Postgres (PGlite) on 127.0.0.1:5433, data in .data/pglite, migrations applied
cp .env.example apps/web/.env.local      # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm dev                                 # terminal 2: http://localhost:3000
pnpm db:seed                             # optional: a demo account with sample data
```

Open `http://localhost:3000/sign-up` and create an account, or sign in as `demo@example.com` / `demo-password-123` after `pnpm db:seed`.

`db:dev` honours `PGLITE_DATA_DIR` (data folder), `DB_DEV_HOST` and `DB_DEV_PORT`. PGlite runs one shared session and every connection logs in as its superuser, which is why every tenant transaction switches to `app_user` itself (spec 00 §8).

## Environment

Next loads `apps/web/.env.local`; every variable is validated in `apps/web/lib/server/env.ts`. `.env.example` lists them all with comments.

| Variable | Required | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | yes | Runtime connection as `app_user` (local: `postgres://app_user:app_user@127.0.0.1:5433/postgres`) |
| `DATABASE_URL_MIGRATIONS` | recommended | Owner connection: migrations and the Better Auth tables (falls back to `DATABASE_URL`) |
| `BETTER_AUTH_SECRET` | yes | At least 32 random characters; placeholder values are rejected in production |
| `BETTER_AUTH_URL` | yes | Origin Better Auth is served from (usually the same as `APP_URL`) |
| `APP_URL` | yes | Public origin; the MCP endpoint is `${APP_URL}/api/mcp` (HTTPS except localhost) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | Optional GitHub sign-in (both or neither) |
| `MEDIA_STORE` | no | `local` (default) or `r2` |
| `MEDIA_LOCAL_DIR` | no | Where local photos go (default `.data/media`; a relative path is resolved against the repo root) |
| `MEDIA_QUOTA_MB` | no | Per-user photo storage, default `200` |
| `LINK_PREVIEWS` | no | `off` never fetches recipe links (default `on`) |
| `COVERS` | no | `off` never looks up Shelf covers (default `on`) |
| `CRON_SECRET` | no | Only for the photo clean-up route; locally, run `pnpm media:gc` instead |
| `ALLOW_UNSAFE_DB_ROLE` | no | `1` disables the production runtime-role guard: only for a production build against `pnpm db:dev` |

Production values and which ones are secrets: [deploying.md](deploying.md#environment-variables).

## Commands

| Command | What |
| --- | --- |
| `pnpm dev` | The app on `http://localhost:3000` |
| `pnpm db:dev` | Local Postgres (PGlite) on `127.0.0.1:5433`, migrations applied |
| `pnpm db:seed` | Create the demo account ([below](#demo-data)). Never runs automatically |
| `pnpm db:seed --reset` | Delete and re-create just the demo account, including its stored photos |
| `pnpm db:migrate` | Apply migrations with `DATABASE_URL_MIGRATIONS ?? DATABASE_URL` (reads only the shell) |
| `pnpm db:generate` | Generate a Drizzle migration from schema changes |
| `pnpm packs:export` | Write each pack's `schema.json`, `view.json` and `SKILL.md` |
| `pnpm media:gc` | Photo clean-up, normally run daily ([deploying.md](deploying.md#photo-clean-up)) |
| `pnpm covers:backfill` | Look up covers for books and shows no save looked up yet (seeded or older records); safe to rerun |
| `pnpm build` | Production build of the app |
| `pnpm test` | Every Vitest suite |
| `pnpm check` | `biome check .` + typecheck of every package + `pnpm test`. The gate for every change |
| `pnpm e2e` | Playwright smoke, not part of `check` ([below](#end-to-end-tests)) |

## Demo data

`pnpm db:seed` creates one account with 15 people and 15 recipes, written through the real services over a simulated three weeks: agent captures, dashboard edits, approvals in Suggestions, an archive, and 4 changes still waiting in Suggestions.

- It never runs automatically (not on `db:dev`, `db:migrate` or app start), and it is idempotent: if the email already exists it changes nothing.
- When the demo set changes, `pnpm db:seed --reset` refreshes the demo account, deleting its stored photos first. To start over completely, stop `db:dev`, delete `.data/pglite`, restart it and seed again.
- **Photos.** Every demo recipe has a photo of the dish, except the one an assistant suggested that is still waiting in Suggestions. The seed uploads the bundled JPEGs (`packages/db/scripts/seed/photos/`, public domain, CC0 or CC BY from Wikimedia Commons; credits and per-file licences in [CREDITS.md](../packages/db/scripts/seed/photos/CREDITS.md); which recipe gets which in `packages/db/scripts/seed/recipe-photos.ts`) through the same pipeline as a dashboard upload, into the configured photo store.
- **Link previews.** Four recipes link to real recipe sites. Their previews come from bundled pages (`packages/db/scripts/seed/link-pages/`), so seeding never uses the network. The preview text in those pages is illustrative, written for this demo, not copied from the sites (the real pages say something else). Shakshuka's page declares nothing, which shows the plain-link fallback.
- **Environment.** The seed reads `DATABASE_URL`, `DATABASE_URL_MIGRATIONS`, `APP_URL` and the media variables from the shell, falling back to `apps/web/.env.local`. `SEED_EMAIL`, `SEED_PASSWORD` and `SEED_NAME` override the defaults. Against Neon, `SEED_PASSWORD` (12+ characters) is required, since a public default password would let anyone in.

## Photos locally

Recipes take photos uploaded in the dashboard (the edit page and the New sheet). Locally they are stored under `.data/media` (or `MEDIA_LOCAL_DIR`). Each upload is shrunk in the browser, then checked, rotated, stripped of metadata and stored by the server as three WebP sizes (about 244 KB in all; the original is not kept). The quota is shown in Settings → Storage. Details: spec 07.

## Testing

| Command | What |
| --- | --- |
| `pnpm test` | All Vitest suites: domain unit tests, DB integration tests on PGlite (RLS as `app_user`), MCP contract tests (SDK client ⇄ in-memory server ⇄ real services), component tests (jsdom) |
| `pnpm check` | Biome, typecheck and tests. Run it before every commit |
| `pnpm --filter @core/media test` | Includes a live R2 round trip (put, presigned get, delete) when `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` are set; skipped otherwise |

Tests never use the network: the link fetcher takes injected DNS and transport. Test layers: domain services against the in-memory unit of work, the db package against PGlite with RLS, web components and actions in Vitest, and one Playwright journey (`pnpm e2e`).

### End-to-end tests

`pnpm e2e` runs a Playwright smoke test that is not part of `check`. One-time setup: `pnpm --filter @app/web exec playwright install chromium`.

It starts its own stack and never touches a running dev setup: `db:dev` on a scratch PGlite dir and port 5434, then `next build && next start -p 3210` into a separate build folder (`.next-e2e`). It then runs the user journey: sign-up, real MCP OAuth and tools, edit and undo, approving a suggestion, checklist scaling, settings, the MCP Apps card, and light, dark and mobile screenshots (`E2E_SCREENSHOT_DIR`, default `apps/web/test-results/screens`). It fails on any browser console error.

### Screenshots of the running app

For UI review or docs, run an isolated stack so you never disturb a dev server on :3000 / :5433:

```bash
PGLITE_DATA_DIR=/tmp/kibako-shots DB_DEV_PORT=5448 pnpm db:dev
# in another terminal, with DATABASE_URL / DATABASE_URL_MIGRATIONS pointing at :5448,
# APP_URL and BETTER_AUTH_URL at http://localhost:3224, MEDIA_LOCAL_DIR on a scratch dir:
NEXT_DIST_DIR=.next-shots pnpm --filter @app/web exec next dev -p 3224
```

Seed it with `pnpm db:seed` (same environment), drive it with Playwright headless, and delete the scratch folders and `apps/web/.next-shots` afterwards. Hide the Next dev indicator by hiding `nextjs-portal` with CSS. The pictures in `docs/screenshots/` were taken this way, at 2× and then downscaled.

## Design work

The visual rules a check can decide (tokens only, no gradients or spinners, `busy` buttons, shared page chrome) are enforced by `tooling/repo-checks`; the judgment calls are in the short `DESIGN.md` and the root `CLAUDE.md`. Tokens live in `apps/web/app/globals.css`.

## Contributing

- **Rules are checks.** `pnpm check` enforces the architecture and conventions (`tooling/repo-checks`, type-level contracts, tests). When a rule can be checked, add a check instead of prose; the root `CLAUDE.md` holds only judgment calls.
- **Dependency direction:** `domain ← packs`, `domain ← db`, `domain ← media`, everything `← web`. The domain never imports the database, Next, React or Drizzle.
- **Business rules live in domain services only**: not in MCP tools, server actions or components.
- **Tenant data only through `UnitOfWork.forTenant(userId, fn)`**; never let a transaction escape.
- **Zod-parse every external input.** No `dangerouslySetInnerHTML`. No `any`.
- **Expected failures are `Result` values**; exceptions are for bugs and infrastructure.
- **New dependencies** need the owner's approval.
- Run `pnpm check` before you open a pull request. If you changed the UI, run `pnpm e2e` too.

References to "spec NN" point to the design specs (retired; read them with `git show 548e3cf:docs/specs/<file>`).
