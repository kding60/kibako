# 00 — Overview, Scope & Architecture Decisions

Source: _AI-Managed Structured Second Brain — Product & Technical Design Doc_ (the "design doc").
These specs are the **binding contract** for implementation. Where they differ from the design doc, the spec wins and the deviation is listed in §5.

## 1. Product in one paragraph

An AI agent (Claude, ChatGPT, Cursor, CLI) is the _librarian_: it writes typed records into **Domain Packs** through a 5-tool MCP server. Every write passes a **Validation Gate** (Zod) that returns machine-actionable errors so the agent can self-correct. Humans use a read-heavy **web dashboard** rendered from declarative **View Configs**, with inline edits, a **Pending Inbox** for `suggest`-mode writes, and **1-click Undo** backed by an immutable revision log.

## 2. Stack (confirmed)

| Concern           | Choice                                                                                                                                           | Notes                                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web + API runtime | **Next.js (App Router, latest stable), React Server Components, Server Actions**                                                                 | Single deployable: dashboard + MCP endpoint + auth endpoints                                                                                                                                          |
| Database          | **Neon Postgres** + `pgvector`                                                                                                                   | Prod driver: `@neondatabase/serverless` **Pool (WebSocket)** via `drizzle-orm/neon-serverless`. **Never `neon-http`** — it has no interactive transactions, which RLS tenant scoping requires (ADR-3) |
| ORM / migrations  | **Drizzle ORM + drizzle-kit**                                                                                                                    | Generated migrations + hand-written SQL migration for roles/RLS/FORCE                                                                                                                                 |
| Auth              | **Better Auth** (email+password + optional GitHub) with its **MCP / OAuth 2.1 provider plugin** (DCR + PKCE + discovery metadata)                | Provides `/.well-known/oauth-authorization-server` and protected-resource metadata                                                                                                                    |
| MCP               | `@modelcontextprotocol/sdk` + `mcp-handler` (Streamable HTTP, stateless)                                                                         | No Redis: Streamable HTTP only, no legacy SSE transport                                                                                                                                               |
| UI                | **shadcn/ui (Base UI variant) + Tailwind CSS v4 + TanStack Table**                                                                               | `react-markdown` (no raw HTML) for markdown                                                                                                                                                           |
| Validation        | **Zod 4** (`z.toJSONSchema` for JSON Schema export)                                                                                              |                                                                                                                                                                                                       |
| Tests             | **Vitest** (unit + integration), **PGlite** (+ `vector` extension) for DB tests, Testing Library for components, Playwright smoke (optional, M5) | No Docker on dev machine                                                                                                                                                                              |
| Lint/format       | **Biome**                                                                                                                                        | One tool, fast                                                                                                                                                                                        |
| Package manager   | **pnpm workspaces**                                                                                                                              |                                                                                                                                                                                                       |

## 3. Scope of this build

In scope = design-doc Phase 1 + Phase 2 core:

- Pack contract, Validation Gate, write policy (capture modes + guardrails), Relationships + Recipes packs.
- Multi-tenant schema with RLS, revisions, pending changes, per-user view configs and pack settings.
- 5-tool MCP server behind Better Auth OAuth.
- Dashboard: packs overview, collection views (cards, table; board + timeline primitives), detail page with all 7 blocks, inline edit, Pending Inbox, history + undo, view customization drawer, MCP connection settings page.
- MCP Apps preview card (`ui://` HTML resource), read-only + deep link (stretch, M5).

Out of scope: Mem0/Cognee projection, marketplace listings, Tier 2/3 views, community pack upload, Investing pack, approve/reject _inside_ chat cards (needs tools beyond the 5-tool surface; see open question Q1).

## 4. Architecture

### 4.1 Workspace layout (brand-agnostic scopes per design doc)

```
apps/
  web/                 @app/web      Next.js: dashboard, server actions, /api/mcp, /api/auth, composition root
packages/
  domain/              @core/domain  Pure TS. Pack contract, ViewConfig schema, Validation Gate, write policy,
                                     JSON merge patch, ports (repository interfaces), application services.
                                     Depends only on zod.
  packs/               @core/packs   Relationships + Recipes pack definitions (schema, view, skill). Depends on @core/domain.
  db/                  @core/db      Drizzle schema, migrations, client factory, withTenant, repository adapters
                                     implementing @core/domain ports, PGlite test harness. Depends on @core/domain.
docs/specs/            this folder
```

Internal packages are **TypeScript-source packages** (no build step): `"exports": { ".": "./src/index.ts" }`, consumed by Next via `transpilePackages`. Each package has its own `vitest.config.ts`; root `pnpm test` runs all.

### 4.2 Layering (hexagonal / ports & adapters)

```
            ┌──────────────── apps/web ────────────────┐
            │  MCP tool adapters    Server Actions/RSC │   ← thin: parse input, resolve user, call service, format output
            │          └──────┬──────────┘             │
            │        composition root (container.ts)   │   ← wires services with db adapters + registry + embeddings
            └─────────────────┼────────────────────────┘
                              v
   @core/domain  services (RecordService, PendingService, HistoryService, ViewService, PackSettingsService)
                   │ uses: PackRegistry, ValidationGate, WritePolicy, ports (UnitOfWork, EmbeddingProvider, Clock, IdGen)
                              ^ implements
   @core/db      DrizzleUnitOfWork (withTenant + RLS), repositories
```

Rules (enforced in review):

1. `@core/domain` imports nothing from `@core/db`, Next, React, or Drizzle.
2. MCP tools and Server Actions contain **no business rules** — capture-mode decisions, merge, validation, revision writing all live in domain services so both entry points behave identically.
3. All tenant data access goes through `UnitOfWork.forTenant(userId, fn)`. There is no API to obtain a repository outside a tenant transaction.
4. All external input (MCP args, form data, view-config overrides) is parsed with Zod at the boundary.
5. Services return typed `Result` values for expected failures (validation, not found, conflict, duplicate); throw only for bugs/infra failures.

## 5. Architecture Decision Records & deviations from the design doc

**ADR-1 Monorepo with TS-source internal packages.** Matches the doc's `@app/*` / `@core/*` convention; no build tooling (no Turborepo) until needed.

**ADR-2 Database drivers by environment.** `createDb(env)` picks: `neon-serverless` Pool when `DATABASE_URL` host ends in `neon.tech`; `node-postgres` otherwise (local Postgres or PGlite socket); `pglite` driver in tests (via `@core/db/testing`, never from the main entry — spec 02 "Review fixes" C6). All three support interactive transactions with the same Drizzle API. Local dev DB = `pnpm db:dev` (PGlite + pglite-socket on `127.0.0.1:5433`, viable per M0 spike, see §8). Because pglite-socket ignores the login user (every connection is the superuser `postgres` in one shared session), `withTenant` **must** run `SET LOCAL ROLE app_user` in every tenant transaction in *all* environments (a no-op on Neon, where the connection already is `app_user`), and code must never use session-level `SET`/`set_config(..., false)`.

**ADR-3 Two-layer tenant isolation.** (a) Repositories are constructed per tenant transaction and always filter/insert by that `userId`; (b) Postgres RLS with `FORCE ROW LEVEL SECURITY`, transaction-scoped `SET LOCAL ROLE app_user` + `set_config('app.current_user_id', $1, true)` (M0 finding, see §8). Runtime connects as role `app_user` (`NOSUPERUSER NOBYPASSRLS`, re-enforced on every migration run; verified at startup by `assertRuntimeRoleSafe`); migrations run as the owner. Two env vars: `DATABASE_URL` (app_user) and `DATABASE_URL_MIGRATIONS` (owner). Auth tables are _not_ under RLS (Better Auth reads sessions without a tenant context) and app_user has **no** privileges on them (spec 02 Decision).

**ADR-4 Text user IDs (deviation).** Better Auth generates text IDs. All `user_id` columns are `TEXT REFERENCES "user"(id) ON DELETE CASCADE`; RLS policies compare text: `user_id = NULLIF(current_setting('app.current_user_id', true), '')`.

**ADR-5 `pending_changes` table (deviation).** The doc's `records.status = 'pending'` cannot represent a _suggested update_ to an existing active record. All suggested writes (create/update/archive) live in `pending_changes`. `records.status` ∈ `active | archived`. A pending _create_ pre-allocates the record UUID so the agent receives a stable `record_id`.

**ADR-6 Richer revisions (deviation).** `record_revisions` adds `operation` (`create|update|archive|restore|revert`), `pack_type`, `schema_version`, `new_data`, `actor_detail` (MCP client name), and `previous_data` becomes nullable (null for `create`). Undo = revert a revision; the revert itself is a revision, so undo is undoable.

**ADR-7 Upsert = JSON Merge Patch (RFC 7386) (clarification).** When `id` is given, `data` is a merge patch applied to current data (objects merged, arrays replaced, `null` removes a key); the _merged result_ is validated against the full schema. When `id` is absent, `data` is the full record.

**ADR-8 Capture-mode resolution (clarification).** Effective mode = the _stricter_ of (user's pack setting ‖ pack default) and the agent-requested `mode`. Agents can tighten, never loosen. `explicit` packs: server treats a write as `suggest` unless the agent passes `mode: "auto"` (the agent asserts the user explicitly commanded it; skill text instructs this). Guardrail "auto-add, never auto-destroy": in effective `auto`, a non-additive update (see 03 §3) is downgraded to `suggest`; agent archives are **always** pending. User (dashboard) writes are always direct. The guardrail also binds agent **reverts** (M3 review): an agent revert that would archive the record (revert of a create / restore) is staged as a pending `archive`, and a `discard_newer` revert (non-latest revision) is staged as a pending `update`; only reverting the latest revision to an active state is applied directly. Only `actor.kind === "user"` is privileged — any other actor kind gets agent behaviour.

**ADR-9 Dedup guard (addition).** Each pack declares `identityFields`. A create whose identity fields case-insensitively match an existing active record is rejected with `DUPLICATE_CANDIDATE` (including the candidate id) unless `allow_duplicate: true`.

**ADR-10 Packs defined in TypeScript (clarification).** Source of truth is `definePack({...})` with a Zod schema; `schema.json`, `view.json`, `SKILL.md` are _generated artifacts_ (`pnpm packs:export`) for the future community spec. A pack-lint test checks every view field reference resolves against the schema.

**ADR-11 Lazy schema upcasting.** Packs carry `version` + `migrations[from] => data`. Reads upcast in memory; next write persists the upcast data and new `schema_version`.

**ADR-12 Embeddings deferred (decided 2026-12-06).** No embedding column, provider, or API key in v1. `search_records` is lexical (Postgres FTS + ILIKE) + JSONB filters; `semantic_query` is accepted and treated as lexical text. Rationale: small per-user corpora, the agent can reformulate queries, avoids cost/failure path/premature dimension lock-in. Adding later = migration + backfill; the M0 spike proved pgvector works on PGlite.

**ADR-13 Tool surface = 6 model-visible + 1 app-only (decided 2026-12-06).** Design doc's 5 tools + `revert_record` (conversational undo; precise via `revision_id` returned by `upsert_record`; stale-undo guard). Plus `resolve_pending`, registered only for MCP-Apps-capable clients with app-only visibility, so chat-card Approve/Reject work without letting the model approve its own suggestions. See spec 04 §3. Service-side enforcement (M3 review): `PendingService.approve` / `approveAll` require `actor.kind === "user"` (else `FORBIDDEN`); `PendingService.resolve` exists **solely** for `resolve_pending` — it is the only approval path that accepts the MCP agent actor, and it never accepts edited data. `revert_record` by an agent applies directly only when undoing the latest revision to an active state; otherwise it stages a pending change (ADR-8) and returns `status: "pending"`. **Amendment (E2E review, 2026-12-06, owner-approved): in-chat approvals are opt-in.** The server cannot verify that `resolve_pending` was called by a card button rather than by the model or a script, so it is gated by a per-user setting `allowChatApprovals` (table `user_settings`, default **false**, toggled in Settings → "Allow approving suggestions from chat" with a one-sentence risk note). Enforcement is in the service layer (authoritative): `PendingService.resolve` returns `FORBIDDEN` ("In-chat approvals are disabled; enable them in Settings or approve in the Inbox.") for both decisions while the setting is off. Additionally the MCP layer lists/accepts `resolve_pending` only when the client declared MCP Apps support **and** the user's setting (loaded per request after auth) is on. Approval revisions record how they were approved (`record_revisions.approved_via` = `dashboard` | `chat`), and the dashboard labels them "<client> · approved by you" / "Approved in chat (<client>)". Details: spec 02, 03, 04, 05 "E2E review" sections.

**ADR-14 Private media uploads (decided 2026-12-08, owner-approved).** Records reference photos as `/media/<id>`; uploads are processed server-side (sharp: three WebP sizes, metadata stripped, original not kept) and stored privately through a domain `MediaStore` port with a local-filesystem adapter (dev/tests) and Cloudflare R2 (S3 API via aws4fetch) in production, selected by `MEDIA_STORE`. Reads go through an authenticated `/media/<id>` route that resolves the row under RLS and redirects to a short-lived presigned URL. One copy per user, random keys, no cross-user dedup. Per-user quota (held-for-undo photos excluded), rate limit and GC are domain rules; agents cannot set photos. Adapters live in a new package `@core/media` (domain ← media ← web; db's seed scripts dev-depend on it). Full spec: 07.

**ADR-15 Link previews and the photo from a recipe's link (decided 2026-12-08).** A pack may declare its source link (`sourceLink = { field, photoField? }`; Recipes: `source_url` → `photo`). After a write commits, a domain post-commit hook (`ServiceDeps.onRecordWritten`, a `UnitOfWork` decorator) lets the web root schedule `LinkPreviewService.syncAfterWrite` with `after()`; the page never fetches. The fetch goes through an SSRF-hardened `LinkFetcher` adapter in `@core/media` (http/https on 80/443, every resolved address vetted and the socket pinned to it, manual redirects re-validated, 5 s / 1 MB caps); HTML is read by `parse5` (the one new dependency, adapter only) and every rule (precedence, JSON-LD, cleaning) is pure domain code. Previews are stored per user, record and URL (`link_previews`, RLS, composite FKs). When the record has no photo and the page declares one, the server puts it through the media pipeline (`MediaService.upload`, quota) and sets it as a **system action**: revision `actor = "system"`, `actor_detail = "link-preview"` (the actor CHECK gains `system`). It never replaces a photo, remembers a removal as a decline, and skips quietly when the quota is full. Agents still cannot send photo bytes or ids (ADR-14 unchanged). `LINK_PREVIEWS=off` disables every fetch. Full spec: 08.

**ADR-16 Read-only public demo (decided 2026-12-08).** With `DEMO_ACCOUNT_EMAIL` set, `GET /demo` signs a visitor in to the seeded demo account with a **read-only session**: a Better Auth session column `read_only` (migration 0007, `input: false`, set only by a server-only plugin endpoint and forced by a session-create hook on every session of the demo account), 1 hour, never refreshed, rate-limited per IP, cleaned up on entry and by the daily cron. The web layer resolves a **principal** (`{ id, readOnly }`) and the composition root hands a read-only principal services built with `access: "read-only"`: the guard lives **in the domain**, deny by default, at the service entry (typed allowlists of read methods; anything else returns `READ_ONLY_DEMO`) and again at the repositories (only read methods exist; a write throws `ReadOnlyError`). Better Auth's own state-changing endpoints (account, sessions, OAuth consent) are refused for a read-only session by one before-hook; password sign-in and sign-up with the demo email answer like any wrong password / taken email. The UI keeps every write control and answers it with one dialog. Full spec: 09.

**Schema fixes to the design doc's packs (deviation):** Relationships adds `touchpoints[]`, `met_at`, `birthday`, `role` (view needs a timeline source). Recipes adds `tags[]`, `bookmarked`, `source_url`, `rating` (view references `tags`/`bookmarked`). See 01.

## 6. Milestones & dispatch plan

| M   | Deliverable                                                                                             | Depends on                 |
| --- | ------------------------------------------------------------------------------------------------------- | -------------------------- |
| M0  | Workspace scaffold, tooling, Next app + shadcn init, PGlite DB spike (RLS + pgvector + SET ROLE proven) | —                          |
| M1  | `@core/domain` contracts + `@core/packs`                                                                | M0                         |
| M2  | `@core/db` schema, migrations, RLS, UoW, repositories, PGlite harness                                   | M0 (ports from spec 03 §1) |
| M3  | Domain services + unit tests (fakes) + integration tests (PGlite)                                       | M1, M2                     |
| M4a | Better Auth + MCP server + tool contract tests                                                          | M3                         |
| M4b | Web dashboard + renderer + component tests                                                              | M3                         |
| M5  | MCP Apps preview card, Playwright smoke, README                                                         | M4                         |

Review gates after M1+M2, M3, M4: independent reviewer agents check spec conformance, security (tenant isolation, XSS), and test quality; findings fixed before the next milestone.

## 7. Open questions

Q1–Q3 resolved on 2026-12-06 → ADR-12, ADR-13. None open.

## 8. Deviations / M0 findings

Recorded by M0 (2026-12-06). Evidence: `packages/db/test/spike.test.ts` (Vitest, runs in `pnpm test`) and `packages/db/spike/socket-check.ts` (`pnpm --filter @core/db spike:socket`).

**Exact versions chosen**

| Package | Version | Note |
| --- | --- | --- |
| next | 16.5.0 | latest stable; `create-next-app` defaults `cacheComponents`/`partialPrefetching` **removed** from `next.config.ts` (see deviations) |
| react / react-dom | 19.3.1 | |
| typescript | 5.9.3 | **not** 7.0.2 (npm `latest`): TS 7 is the native compiler and ships no JS API (`main` missing), which `next build`'s type-check needs. `create-next-app` itself pins `^5`. |
| tailwindcss / @tailwindcss/turbopack | 4.3.5 | Tailwind v4 via the Turbopack CSS loader (no PostCSS config) |
| shadcn CLI | 4.24.1 | **Base UI variant**: `shadcn init -b base -p nova` → `components.json` `style: "base-nova"`; `@base-ui/react` 1.9.0; `cn` helper from the `cn` package (shadcn's clsx+tailwind-merge replacement) |
| drizzle-orm / drizzle-kit | 0.45.4 / 0.31.11 | |
| zod | 4.6.7 | |
| @electric-sql/pglite | 0.6.1 | |
| @electric-sql/pglite-pgvector | 0.1.1 | **pgvector is no longer bundled in pglite 0.6** (`@electric-sql/pglite/vector` is gone); import `{ vector } from "@electric-sql/pglite-pgvector"` (pgvector 0.8.7) |
| @electric-sql/pglite-socket | 0.3.1 | |
| pg / @neondatabase/serverless / ws | 8.23.1 / 1.2.2 / 8.23.1 | |
| vitest / @biomejs/biome | 5.1.2 / 2.6.10 | |

**Spike results**

- **(a) pgvector on PGlite — PASS.** `CREATE EXTENSION vector`, `vector(3)` column, `ORDER BY embedding <=> $q::vector` returns correct cosine order, `1 - (a <=> b)` scores, and an `hnsw (embedding vector_cosine_ops)` index can be created.
- **(b) RLS under a role switch in a Drizzle transaction — PASS.** Role `app_user NOSUPERUSER NOBYPASSRLS`, table with `ENABLE` + `FORCE ROW LEVEL SECURITY` and the ADR-4 policy. Inside `db.transaction(tx => …)` doing `` tx.execute(sql`set local role app_user`) `` + `` tx.execute(sql`select set_config('app.current_user_id', ${userId}, true)`) ``: `current_user = 'app_user'` (session_user stays `postgres`, `rolsuper/rolbypassrls = false`), only own rows visible, insert of another tenant's row rejected with SQLSTATE `42501` ("new row violates row-level security policy"), cross-tenant UPDATE/DELETE affect 0 rows, no tenant set ⇒ 0 rows, role + setting reset after commit, rollback on throw. The PGlite owner is a superuser and bypasses RLS, so tests **must** go through `SET LOCAL ROLE app_user`.
- **(c) pglite-socket serving a `pg.Pool` — VIABLE with constraints.** With `new PGLiteSocketServer({ db, host, port, maxConnections: N })` (default `maxConnections` is **1**; must be raised):
  1. PASS — 5+ concurrent pooled connections connect and stay open; all report the same `pg_backend_pid()` (one shared PGlite session, queries multiplexed through a global queue).
  2. FINDING — the startup user is **ignored**: connecting as `app_user` yields `current_user = session_user = 'postgres'` (superuser, RLS bypassed). Hence the mandatory `SET LOCAL ROLE app_user` in ADR-2/ADR-3.
  3. PASS — transactions are pinned: while connection A is inside `BEGIN … COMMIT`, other connections' queries wait; after commit B sees `postgres` again.
  4. PASS — 300 concurrent parameterized (extended-protocol) queries over a pool of 8 returned 0 wrong results.
  5. PASS — 60 interleaved tenant transactions (`SET LOCAL ROLE` + `set_config(..., true)`) on 8 pooled connections: 0 saw a wrong role or tenant.
  6. FINDING — session-level `SET ROLE` / `set_config(..., false)` on one connection **leaks** to all others. Only transaction-scoped state is safe.
  7. PASS — `drizzle-orm/node-postgres` `db.transaction` over the socket works (role switch, RLS, vector operators).

**`db:dev` decision:** built — `packages/db/scripts/db-dev.ts` (`pnpm db:dev`): PGlite + pgvector persisted in `<repo>/.data/pglite` (overrides: `PGLITE_DATA_DIR`, `DB_DEV_HOST`, `DB_DEV_PORT`), `maxConnections: 32`, ensures `vector` + `app_user` (LOGIN password `app_user`, dev only), applies Drizzle migrations from `packages/db/migrations` once `meta/_journal.json` exists, served on `127.0.0.1:5433`. Verified with `psql` and persistence across restart. No `brew` fallback needed. Caveat: throughput is single-threaded and long transactions block every other connection (fine for dev / E2E smoke).

**Other deviations / notes for later milestones**

- Drizzle 0.45 wraps driver errors in `DrizzleQueryError` ("Failed query: …"); the Postgres error (`message`, `code` SQLSTATE) is on `err.cause`. Map RLS/unique violations from `cause.code` (e.g. `42501`, `23505`).
- Construct a PGlite Drizzle db: `const client = await PGlite.create({ extensions: { vector } }); const db = drizzle({ client });` (`drizzle-orm/pglite`). Raw SQL results: `` db.execute<Row>(sql`…`) `` → `{ rows, affectedRows }`.
- `next.config.ts`: `cacheComponents` / `partialPrefetching` (new `create-next-app` 16.5 defaults) were removed to keep request-time auth/DB reads simple; revisit only deliberately. `transpilePackages: ["@core/domain", "@core/packs", "@core/db"]`; `serverExternalPackages: ["@electric-sql/pglite", "pg", "ws"]` (M1+M2 review: load WASM/native drivers from node_modules instead of bundling them).
- Fonts: shadcn init injects `next/font/google` (Geist); replaced with a system font stack so `next build` never needs network.
- Biome also formats Markdown by default; `**/*.md` is now excluded (the M0 run reformatted these specs once — whitespace/emphasis only, no content change).
- Root scripts `db:generate`, `db:migrate`, `packs:export` are echo stubs until M1/M2. (M2: `db:generate` / `db:migrate` are now real, see spec 02 §5.)

