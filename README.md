# Kibako

**Kibako** (木箱, "wooden box") is an AI-managed, structured second brain. Your AI assistant (Claude Code, Claude.ai, any MCP client) files **typed records** — people, recipes, … — into **Domain Packs** through a small MCP server; you browse, edit, approve and undo them in a Next.js dashboard. Every write is validated against the pack's schema, every change is a revision you can revert, and writes the assistant should not make on its own wait in your **Pending Inbox**.

## Architecture

```
  MCP client (Claude …)                        Browser
        │  Streamable HTTP + OAuth 2.1 (PKCE, DCR)    │  cookies (Better Auth)
        ▼                                             ▼
┌─────────────────────────── apps/web (Next.js App Router) ───────────────────────────┐
│ /api/mcp ─ requireMcpAuth ─ McpServer: 6 tools + app-only resolve_pending          │
│            + ui://kibako/record-card (MCP Apps preview card)                 │
│ /api/auth, /.well-known/*  Better Auth (+ @better-auth/mcp OAuth server)           │
│ dashboard pages + server actions ── renderer (ViewConfig → cards/table/detail)     │
│ lib/server/container.ts (composition root)                                        │
└───────────────┬─────────────────────────────────────────────────────────────────────┘
                ▼
   @core/domain  services (records, pending, history, views, settings),
                 Validation Gate, write policy, pack contract, ports  ◄── @core/packs
                ▼                                                          (Relationships, Recipes)
   @core/db      Drizzle schema + migrations, RLS, UnitOfWork.forTenant
                ▼
   Postgres      app_user role (RLS + FORCE)  ·  owner role (migrations, auth tables)
```

Dependency direction: `domain ← packs`, `domain ← db`, everything `← web`. Business rules live only in domain services. Details and decisions: [docs/specs](docs/specs) (start with [00 — overview & ADRs](docs/specs/00-overview-and-adrs.md)).

## Packages

| Package | Path | What |
| --- | --- | --- |
| `@app/web` | `apps/web` | Next.js app: dashboard, server actions, `/api/mcp`, `/api/auth`, MCP Apps card |
| `@core/domain` | `packages/domain` | Pure TS: pack contract, ViewConfig, Validation Gate, write policy, services (depends only on zod) |
| `@core/packs` | `packages/packs` | The Relationships and Recipes packs (schema, view, agent instructions) |
| `@core/db` | `packages/db` | Drizzle schema/migrations, RLS, `withTenant`, repositories, PGlite test harness, `db:dev` |
| `@core/media` | `packages/media` | Photo storage adapters: local folder and Cloudflare R2 (aws4fetch), the sharp image processor, media config ([spec 07](docs/specs/07-media.md)) |

## Quick start (local)

Requires Node ≥ 22 and pnpm 9. No Docker: the local database is PGlite served over the Postgres wire protocol.

```bash
pnpm install
pnpm db:dev                              # terminal 1: Postgres (PGlite) on 127.0.0.1:5433, data in .data/pglite, migrations applied
cp .env.example apps/web/.env.local      # set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm dev                                 # terminal 2: http://localhost:3000
pnpm db:seed                             # optional: demo account with sample data (--reset to refresh it)
```

Open `http://localhost:3000/sign-up` and create an account, or sign in as `demo@example.com` / `demo-password-123` after `pnpm db:seed`. `db:dev` honours `PGLITE_DATA_DIR` and `DB_DEV_PORT`.

### Demo data (`pnpm db:seed`)

Creates one account with 15 people and 15 recipes (some still waiting in the Inbox) written through the real services over a simulated three weeks: agent captures, dashboard edits, Inbox approvals, an archive, and 4 changes still waiting in the Pending Inbox. It never runs automatically (not on `db:dev`, `db:migrate` or app start), and it is idempotent: if the email already exists it changes nothing. To start over locally, stop `db:dev`, delete `.data/pglite`, restart it and seed again. Every demo recipe has a photo of the dish, except the one an assistant suggested that is still in the Inbox: the seed uploads the bundled JPEGs (`packages/db/scripts/seed/photos/`, public domain / CC0 / CC BY from Wikimedia Commons, credits and per-file licences in `CREDITS.md` there, picks in `packages/db/scripts/seed/recipe-photos.ts`) through the same pipeline as a dashboard upload, into the configured photo store (`MEDIA_STORE`, default the local folder `.data/media`; the seed reads `apps/web/.env.local` like the app). Four recipes link to real recipe sites; their link previews come from bundled pages (`packages/db/scripts/seed/link-pages/`), so seeding never uses the network. The preview text in those pages is illustrative, written for this demo, not copied from the sites (the real pages say something else), and Shakshuka's page declares nothing, which shows the plain-link fallback. When the demo set changes, `pnpm db:seed --reset` refreshes the demo account, deleting its stored photos first (a plain `pnpm db:seed` leaves an existing one as it is).

### Photos (`pnpm media:gc`)

Recipes take photos uploaded in the dashboard (edit page and the New sheet). Locally they are stored under `.data/media` (or `MEDIA_LOCAL_DIR`); in production in a private Cloudflare R2 bucket (below). Each upload is shrunk in the browser, then checked, rotated, stripped of metadata and stored by the server as three WebP sizes (about 244 KB in all; the original is not kept). A per-user quota (`MEDIA_QUOTA_MB`, default 200) is shown in Settings → Storage. Clean-up deletes uploads never saved into a record (after 24 hours; the photo control discards its own replaced or removed upload at once) and photos kept only for undo (30 days after they were replaced or removed): on Vercel a daily cron (`apps/web/vercel.json` → `/api/cron/media-gc`, needs `CRON_SECRET`); elsewhere run `pnpm media:gc` daily with the same environment as the app. Details: [spec 07](docs/specs/07-media.md).

It reads `DATABASE_URL` / `DATABASE_URL_MIGRATIONS` / `APP_URL` from the shell, falling back to `apps/web/.env.local`. `SEED_EMAIL`, `SEED_PASSWORD` and `SEED_NAME` override the defaults; against Neon `SEED_PASSWORD` (12+ characters) is required, since a public default password would let anyone in.

Environment (`apps/web/.env.local`, validated in `apps/web/lib/server/env.ts`):

| Variable | Required | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | yes | Runtime connection as `app_user` (local: `postgres://app_user:app_user@127.0.0.1:5433/postgres`) |
| `DATABASE_URL_MIGRATIONS` | recommended | Owner connection: migrations and the Better Auth tables (falls back to `DATABASE_URL`) |
| `BETTER_AUTH_SECRET` | yes | ≥ 32 random characters; placeholder values are rejected in production |
| `BETTER_AUTH_URL` | yes | Origin Better Auth is served from (usually = `APP_URL`) |
| `APP_URL` | yes | Public origin; the MCP endpoint is `${APP_URL}/api/mcp` (HTTPS except localhost) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | Optional GitHub sign-in (both or neither) |
| `ALLOW_UNSAFE_DB_ROLE` | no | `1` disables the production runtime-role guard — only for a production build against `pnpm db:dev` |

Other commands: `pnpm db:seed` (demo account, above), `pnpm db:migrate` (apply migrations with `DATABASE_URL_MIGRATIONS ?? DATABASE_URL`), `pnpm db:generate` (Drizzle migration from schema changes), `pnpm packs:export`, `pnpm build`.

## Connecting an MCP client

```bash
claude mcp add --transport http kibako http://localhost:3000/api/mcp
```

then `/mcp` → Authenticate, sign in, Approve. Claude.ai custom connectors, other clients and troubleshooting: [docs/mcp-setup.md](docs/mcp-setup.md). The dashboard's Settings page shows the exact URL and command for your deployment.

Tools: `get_schema`, `search_records`, `get_record`, `upsert_record`, `delete_record`, `revert_record` (+ the UI-only `resolve_pending`, see Security). Hosts that support **MCP Apps** render a preview card for `get_record` / `upsert_record` results (`ui://kibako/record-card`: pack, title, key fields, Saved / Pending approval, Open in dashboard, and Approve/Reject when allowed).

## Testing

| Command | What |
| --- | --- |
| `pnpm test` | All Vitest suites: domain unit tests, DB integration tests on PGlite (RLS as `app_user`), MCP contract tests (SDK client ⇄ in-memory server ⇄ real services), component tests (jsdom) |
| `pnpm check` | `biome check .` + typecheck of every package + `pnpm test` — the gate for every change |
| `pnpm --filter @core/media test` | Includes a live R2 round trip (put, presigned get, delete) when `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` are set; skipped otherwise |
| `pnpm e2e` | Playwright smoke (not part of `check`). One-time: `pnpm --filter @app/web exec playwright install chromium`. Starts its own `db:dev` (scratch dir, port 5434) and `next build && next start -p 3210` (distDir `.next-e2e`), then runs the user journey: sign-up, real MCP OAuth + tools, edit/undo, Inbox approval, checklist scaling, settings, the MCP Apps card, and light/dark/mobile screenshots (`E2E_SCREENSHOT_DIR`, default `apps/web/test-results/screens`). Fails on any browser console error. |

## Deploying (Vercel + Neon)

1. **Neon**: create a project (Postgres 16+). Its default role (e.g. `neondb_owner`) is the **owner**.
2. **Migrate** with the owner connection — this creates the tables, RLS policies and the `NOLOGIN` role `app_user`, and hardens it:
   ```bash
   DATABASE_URL_MIGRATIONS='postgres://neondb_owner:…@ep-….neon.tech/neondb?sslmode=require' pnpm db:migrate
   ```
   Use the owner string from Neon's **Connect** dialog with connection pooling **off** (host without `-pooler`). The migrate script reads only the shell, not `.env.local`.
3. **Give `app_user` a login** (Neon SQL editor, as the owner). Use a new password, **not** the owner's: generate one with `openssl rand -hex 24` (hex keeps it URL-safe; otherwise URL-encode `@ : / ? # % &`).
   ```sql
   ALTER ROLE app_user LOGIN PASSWORD '<strong-password>';
   ```
   Running it again replaces the password. The migration created `app_user` with SQL, so Neon's console may not list it under Roles, and a connection string copied from Neon's **Connect** dialog for it has **no password**: add it yourself. Use the **pooled** host for the runtime URL: `postgres://app_user:<password>@ep-…-pooler.….neon.tech/neondb?sslmode=require`. Do not create `app_user` in the Neon console instead: console roles join `neon_superuser`, which the app refuses to run as.
4. **Vercel**: import the repo, set the project's **Root Directory** to `apps/web` (framework Next.js; pnpm is picked up from the lockfile), and set the environment variables:
   - `DATABASE_URL` = the `app_user` URL (step 3)
   - `DATABASE_URL_MIGRATIONS` = the owner URL (Better Auth tables are owner-only; `app_user` has no privileges on them)
   - `BETTER_AUTH_SECRET` = output of `openssl rand -base64 32`
   - `APP_URL` and `BETTER_AUTH_URL` = your production origin, e.g. `https://brain.example.com` (HTTPS; MCP tokens are bound to `${APP_URL}/api/mcp`)
   - optional `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`
   - optional `LINK_PREVIEWS` = `off` to never fetch recipe links (default `on`: previews and the photo from a recipe's link, spec 08)
   - `CRON_SECRET` = output of `openssl rand -base64 32` (Production): Vercel Cron sends it to the daily photo clean-up (`apps/web/vercel.json` → `/api/cron/media-gc`); without it that route refuses every call
   Do **not** set `ALLOW_UNSAFE_DB_ROLE`: in production the server refuses tenant queries if `DATABASE_URL`'s role is a superuser, has `BYPASSRLS` or is a member of `neon_superuser`.
5. **Photo storage** (Cloudflare R2, private): see the next section; without it, photos are written to the function's disk and lost.
6. Deploy, sign up, and connect your MCP client to `https://<your-domain>/api/mcp`. Re-run step 2 for each release that adds migrations (before or with the deploy).

**Demo deployment:** don't put a demo account in the production database. Make a Neon branch (e.g. `demo`) from an empty parent, run steps 2–3 against it, seed it (`DATABASE_URL=<demo app_user url> DATABASE_URL_MIGRATIONS=<demo owner url> SEED_PASSWORD=… pnpm db:seed`), and point a separate Vercel project or preview environment at it. Reset it to a clean state by resetting the branch and re-seeding.

Neon hosts (`*.neon.tech`) automatically use `@neondatabase/serverless` over WebSockets; other hosts use `pg`.

### Photo storage on Cloudflare R2

Photos stay private: the bucket is never public. The app checks the session and the photo's owner on every `/media/<id>` request, then redirects the browser to a presigned URL valid for an hour.

1. **Bucket.** Cloudflare dashboard → R2 Object Storage → **Create bucket**. Name: 3–63 lowercase letters, digits and hyphens, no dots (e.g. `kibako-photos`). Location: Automatic. Jurisdiction: **default** (EU-jurisdiction buckets use a different endpoint that the app does not support). Leave **Public access off** (no `r2.dev` subdomain, no custom domain) and add **no CORS policy**: images load through a redirect, which needs none.
2. **API token.** R2 Object Storage → **Manage API tokens** → **Create API token** (an account token, or a user token): Permissions **Object Read & Write**; **Specify bucket(s)**: only the bucket from step 1; TTL as you like. Create it, then copy the **Access Key ID** and **Secret Access Key** (S3 credentials; the secret is shown once). The **Account ID** is on the R2 overview page (32 hex characters).
3. **Vercel** → Project → Settings → Environment Variables (Production, and Preview if previews should keep photos):
   - `MEDIA_STORE` = `r2`
   - `R2_ACCOUNT_ID`, `R2_BUCKET`
   - `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (mark both **Sensitive**)
   - optional `MEDIA_QUOTA_MB` (default `200`)
4. **Redeploy.** The Content Security Policy's `img-src` gets exactly `https://<bucket>.<account>.r2.cloudflarestorage.com` at build time, so a change to `R2_ACCOUNT_ID` or `R2_BUCKET` needs a new deployment. A missing or malformed variable makes the first photo request fail with a message naming it (values are never logged).
5. **Check:** upload a photo on a recipe's edit page, open the recipe, and confirm the image request redirects (302) to `…r2.cloudflarestorage.com/u/<user>/…/m.webp?X-Amz-…` and loads. Optional: run `pnpm --filter @core/media test` with the four `R2_*` variables exported for a live round trip.
6. **Clean-up job:** on Vercel it is the daily cron in `apps/web/vercel.json` (`GET /api/cron/media-gc`, 04:17 UTC), which runs only with `CRON_SECRET` set (deploy step 4); check it under Project → Settings → Cron Jobs. Each run handles up to 200 users within 45 s and continues on the next day. Off Vercel, schedule `pnpm media:gc` daily with `DATABASE_URL`, `DATABASE_URL_MIGRATIONS` and the media variables.
7. **Preview deployments:** uploads are accepted only from the `APP_URL` / `BETTER_AUTH_URL` origin. On a Vercel preview URL they are refused (403) unless both are set to that preview's URL in the Preview environment (or use a fixed preview domain).

Deleting an account: there is no in-app account deletion yet. `MediaService.purgeUser(userId)` deletes a user's stored photos (objects, then rows) and must run before the user row is deleted (the `media` rows would cascade away and orphan the objects); `pnpm db:seed --reset` does this for the demo account.

## Security model (summary)

- **Tenant isolation in the database.** Every app table has RLS **ENABLE + FORCE** with a `user_id = current_setting('app.current_user_id')` policy. All tenant data goes through `UnitOfWork.forTenant(userId, fn)`, which opens a transaction, `SET LOCAL ROLE app_user` and sets the tenant id transaction-locally. `app_user` is `NOSUPERUSER NOBYPASSRLS`, has least-privilege grants (revisions are append-only, no access to auth tables), and production refuses to run on an unsafe runtime role.
- **Write guardrails.** Agents write only through the Validation Gate (strict JSON Schema per pack, JSON-Pointer errors the model can fix). Per-pack capture modes decide whether agent writes apply directly or are staged; destructive or overwriting updates and every agent delete are always staged in the Pending Inbox ("never auto-destroy"). Every applied change is a revision, revertible from the dashboard or with `revert_record`.
- **Auth.** Better Auth sessions for the dashboard; OAuth 2.1 for MCP (dynamic client registration, PKCE S256, audience-bound 15-minute JWT access tokens, refresh tokens; the consent page shows the redirect origin prominently because client names are unverified). Security headers incl. `frame-ancestors 'none'`.
- **Private photos.** Uploads are checked by their bytes (JPEG/PNG/WebP), size- and pixel-capped, re-encoded without metadata, stored under random per-user keys, counted against a per-user quota and rate-limited. They are served only to their owner (another user's id is a 404) via short-lived presigned R2 URLs; `img-src` allows only the app and that one bucket host. Agents can never set or change a photo.
- **Link previews (outbound fetches).** A recipe's source page is read after the save, in the background, never while a page renders. Only http/https on ports 80/443; every DNS answer is checked (no private, loopback, link-local, CGNAT, multicast or cloud-metadata addresses, in any IPv4-mapped or NAT64 form) and the connection is pinned to the checked address; redirects are followed by hand (at most 3, each re-checked); 5 s, 1 MB of HTML; no cookies or credentials; 20 fetches a minute per user. Preview text is stored and shown as plain text. A photo taken from the page goes through the same upload pipeline and quota, is recorded in history as "Link preview", never replaces a photo and is never re-added once removed. `LINK_PREVIEWS=off` turns every fetch off.
- **In-chat approvals are opt-in.** `resolve_pending` (Approve/Reject on the MCP Apps card) is app-only, listed only for MCP Apps clients, and works only if you enable "Allow approving suggestions from chat" in Settings (off by default) — the server cannot prove a human clicked, so the service re-checks the setting on every call and records such approvals as "Approved in chat (<client>)".
- **No XSS sinks.** No `dangerouslySetInnerHTML`; links pass a protocol allow-list; the MCP Apps card is a self-contained document (no external URLs, CSP `default-src 'none'`) that builds its DOM with `textContent`.

## Specs

[00 overview & ADRs](docs/specs/00-overview-and-adrs.md) · [01 packs & views](docs/specs/01-packs-and-views.md) · [02 data layer](docs/specs/02-data-layer.md) · [03 write path & services](docs/specs/03-write-path-and-services.md) · [04 MCP & auth](docs/specs/04-mcp-and-auth.md) · [05 web dashboard](docs/specs/05-web-dashboard.md) · [06 engineering standards](docs/specs/06-engineering-standards.md) · [MCP setup](docs/mcp-setup.md)
