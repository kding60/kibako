# 02 — Data Layer (`@core/db`)

## 1. Tables

Drizzle schema in `packages/db/src/schema/{auth.ts,app.ts}`. Auth tables (`user`, `session`, `account`, `verification`, plus OAuth tables required by the Better Auth MCP/OAuth plugin: `oauth_application`, `oauth_access_token`, `oauth_consent`) are generated with the Better Auth CLI and committed; they live in schema `public` and are **not** RLS-protected.

App tables (all `user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE`, all timestamps `timestamptz NOT NULL DEFAULT now()`):

```sql
CREATE TABLE records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  pack_type varchar(64) NOT NULL,
  schema_version int NOT NULL DEFAULT 1,
  status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  data jsonb NOT NULL,
  search_text text NOT NULL DEFAULT '',          -- flattened string leaves, maintained by app on write
  -- no embedding column in v1 (ADR-12: embeddings deferred; added later by migration + backfill)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX records_user_pack_status_idx ON records(user_id, pack_type, status, updated_at DESC);
CREATE INDEX records_data_gin ON records USING gin (data jsonb_path_ops);
-- no FTS GIN index: the `fts OR ilike` search predicate cannot use it (see Review fixes C7)
ALTER TABLE records ADD CONSTRAINT records_id_user_id_unique UNIQUE (id, user_id);   -- composite FK target

CREATE TABLE record_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,        -- monotonic ordering; created_at ties within one transaction
  record_id uuid NOT NULL,                        -- FK (record_id, user_id) → records(id, user_id), NO ACTION
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  pack_type varchar(64) NOT NULL,
  operation varchar(16) NOT NULL CHECK (operation IN ('create','update','archive','restore','revert')),
  schema_version int NOT NULL,
  previous_data jsonb,                            -- null for create
  new_data jsonb,                                 -- data after the operation
  previous_status varchar(16), new_status varchar(16) NOT NULL,
  actor varchar(16) NOT NULL CHECK (actor IN ('agent','user')),
  actor_detail varchar(128),                      -- MCP client name, or 'dashboard'
  reverts_revision_id uuid,                       -- FK (reverts_revision_id, user_id) → record_revisions(id, user_id)
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE INDEX record_revisions_record_idx ON record_revisions(record_id, seq DESC);
CREATE INDEX record_revisions_user_idx ON record_revisions(user_id, seq DESC);

CREATE TABLE pending_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,        -- insertion order (created_at ties; PGlite clock is ms)
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  pack_type varchar(64) NOT NULL,
  record_id uuid NOT NULL,                        -- target; pre-allocated for create (no FK: row may not exist yet)
  operation varchar(16) NOT NULL CHECK (operation IN ('create','update','archive')),
  payload jsonb,                                  -- create: full data; update: merge patch; archive: null
  schema_version int NOT NULL,
  reason varchar(32) NOT NULL,                    -- 'capture_mode_suggest' | 'non_additive_update' | 'agent_archive' | 'explicit_pack'
  actor_detail varchar(128),
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','superseded','failed')),
  failure jsonb,                                  -- validation errors if approval failed
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX pending_changes_user_status_idx ON pending_changes(user_id, status, seq DESC);
CREATE INDEX pending_changes_record_idx ON pending_changes(record_id);

CREATE TABLE user_view_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  pack_type varchar(64) NOT NULL,
  view_override jsonb NOT NULL,
  created_at ..., updated_at ...,
  UNIQUE (user_id, pack_type)
);

CREATE TABLE user_pack_settings (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  pack_type varchar(64) NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  capture_mode varchar(16) CHECK (capture_mode IN ('auto','suggest','explicit')),  -- null = pack default
  updated_at ...,
  PRIMARY KEY (user_id, pack_type)
);
```

## 2. Roles, RLS, FORCE (hand-written migration `0001_rls.sql`, after Drizzle's generated `0000`)

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS;   -- LOGIN + password set out-of-band per env (Neon console / setup script)
  END IF; END $$;
GRANT USAGE ON SCHEMA public TO app_user;
-- Superseded by 0003_privileges.sql (see "Review fixes" C1/C4): no blanket grant, no default
-- privileges; explicit per-table grants, nothing at all on Better Auth tables:
--   records SELECT, INSERT, UPDATE           (no DELETE: archive is a status change)
--   record_revisions SELECT, INSERT          (append-only)
--   pending_changes SELECT, INSERT, UPDATE
--   user_view_configs SELECT, INSERT, UPDATE, DELETE
--   user_pack_settings SELECT, INSERT, UPDATE

-- for each of: records, record_revisions, pending_changes, user_view_configs, user_pack_settings
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <t> FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
```
With no tenant set, every app-table query returns zero rows and every insert fails. `updated_at` is set by the app (no triggers) so behavior is identical under PGlite.

## 3. Client & tenant scoping

```ts
// packages/db/src/client.ts
export type Db = /* Drizzle database type, driver-agnostic via PgDatabase<...> */;
export function createDb(opts: { url: string }): Db;   // ADR-2 driver selection (neon-serverless | node-postgres)
// PGlite: createPgliteDb(pglite) in @core/db/testing; runMigrations({ pglite }) in @core/db/migrate

// packages/db/src/tenant.ts  (internal: not exported from @core/db; tests import it from @core/db/testing)
export async function withTenant<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  // validates userId is non-empty string; db.transaction(async tx => {
  //   await tx.execute(sql`set local role app_user`);   // REQUIRED in every env (M0 finding, 00 §8)
  //   await tx.execute(sql`select set_config('app.current_user_id', ${userId}, true)`); return fn(tx); })
}
export class DrizzleUnitOfWork implements UnitOfWork {   // port from spec 03 §1
  constructor(db: Db) {}
  forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T>; // withTenant + construct repos bound to (tx, userId)
}
```
`Tx` must never escape `fn` (document; reviewers check). `Db` is a module-level singleton in the web app (`apps/web/lib/server/db.ts`), lazily created.

## 4. Repositories (implement ports in spec 03 §1)

`DrizzleRecordRepo`, `DrizzleRevisionRepo`, `DrizzlePendingChangeRepo`, `DrizzleViewConfigRepo`, `DrizzlePackSettingsRepo`. Every query _also_ includes `eq(t.userId, this.userId)` (defense in depth), every insert sets `userId` from the bound tenant. Map rows ↔ domain types (camelCase, `Date`), never leak Drizzle row types.

Search implementation (`RecordRepo.search`):

- Always: `status = ANY(statuses)` (default active), optional `pack_type`.
- `filters`: `data @> $filters::jsonb` (top-level equality / array-contains; uses GIN).
- `text`: `to_tsvector('simple', search_text) @@ websearch_to_tsquery('simple', $text)` OR `search_text ILIKE '%' || $text || '%'` (escape `%`/`_`); score = `0.1 + least(1, greatest(ts_rank, 1e-6))` for word matches, exactly `0.1` for ILIKE-only matches, `0` without text. Only plain words are contractual (port doc, spec 03 §1); websearch operators (OR, `-x`, quotes) are an adapter detail services must not rely on.
- `limit` clamp 1..50 (default 20); order by score desc, `updated_at` desc, `id` desc.

## 5. Migrations & scripts

- `drizzle.config.ts` (uses `DATABASE_URL_MIGRATIONS`), `pnpm db:generate`, `pnpm db:migrate` (programmatic migrator, runs all SQL in `packages/db/migrations`).
- `pnpm db:dev`: local dev database without Docker — runs PGlite persisted under `.data/pglite`, exposed over the Postgres wire protocol via `@electric-sql/pglite-socket` on `127.0.0.1:5433`, applies migrations, and creates `app_user` with LOGIN password `app_user` (dev only). If the M0 spike shows pglite-socket can't support the app (multiple pooled connections, `SET ROLE`), fall back to documenting `brew install postgresql@17 pgvector` and record the decision in `docs/specs/00` ADR-2.

- `pnpm db:seed` (added 2026-12-06): `packages/db/scripts/seed.ts` + `scripts/seed/` — one demo account (Better Auth `user` + `credential` account inserted as owner, scrypt hash via `better-auth/crypto`), data written through `createServices` on the app_user `DrizzleUnitOfWork` so RLS, the gate, revisions and pending changes are real. Explicit only (never on startup), idempotent by email. Timestamps are DB-assigned, so after each step the seed (as owner) moves that step's new rows' `created_at` / `updated_at` / `resolved_at` back to a simulated time over the previous three weeks; ordering is by `seq`, so history order is unaffected. Lives in `scripts/`, not `src/`, so `better-auth` stays a dev dependency of `@core/db`. Requires `SEED_PASSWORD` for Neon URLs. Test: `test/seed.test.ts`. `--reset` (added 2026-12-07) first deletes that one account as owner (tenant tables cascade from `user`), so the demo data can be refreshed without wiping the database; refused on Neon unless `SEED_ALLOW_REMOTE_RESET=1`.

## 6. Test harness (`@core/db/testing`)

```ts
export async function createTestDb(): Promise<{
  db: Db /* connected AS app_user */;
  ownerDb: Db;
  seedUser(id?: string): Promise<string>;
  close(): Promise<void>;
}>;
```
Creates an in-memory PGlite, runs all migrations as owner, then makes `db` run every transaction under `SET ROLE app_user` (or a role-switched connection) so **RLS is actually exercised** — tests must prove a superuser path is _not_ what's being tested (one test asserts `current_user = 'app_user'` inside `withTenant`). One PGlite per test file; truncate between tests.

Required integration tests (in `packages/db/test/`):

- RLS: tenant A cannot read/update/delete tenant B rows in every app table, including by direct `db.execute` inside `withTenant(A)`; insert with mismatched `user_id` fails; no-tenant query returns 0 rows.
- `record_revisions` UPDATE/DELETE denied for app_user.
- Repos: CRUD round trips, search by filters / text / pack / status / limit clamp; revisions ordered by `seq` even when inserted in the same transaction.
- Transaction rollback: error inside `forTenant` leaves no partial rows.

## Deviations (M2, 2026-12-06)

Implementation: `packages/db` (`src/schema/{app,auth}.ts`, `migrations/0000_init.sql` + `0001_rls.sql`, `src/{client,tenant,unit-of-work,migrate}.ts`, `src/repos/*`, `src/testing/index.ts`).

1. **Auth tables (§1).** Better Auth 1.7.29 + `jwt()` + `mcp()` from `@better-auth/mcp` 1.7.29 (see 04 §5) generate `user`, `session`, `account`, `verification`, `jwks`, `oauth_client`, `oauth_resource`, `oauth_client_resource`, `oauth_refresh_token`, `oauth_access_token`, `oauth_consent`, `oauth_client_assertion` — not the `oauth_application` set of the pre-1.7 `mcp` plugin. Columns are snake_case; timestamps are `timestamp` without time zone exactly as the CLI emits them (file is generated, never hand-edited). Generator config: `packages/db/scripts/auth-schema.config.ts` (`pnpm --filter @core/db auth:generate`).
2. **Extra statements in `0001_rls.sql` (§2).** (a) `GRANT app_user TO CURRENT_USER WITH INHERIT FALSE, SET TRUE` (plain `GRANT` on PG < 16): `withTenant` runs `SET LOCAL ROLE app_user` everywhere, and on PG ≥ 16 (Neon) a role's creator only gets ADMIN OPTION, which does not allow `SET ROLE`. INHERIT FALSE keeps the owner from inheriting app_user's privileges. (b) `GRANT USAGE, SELECT ON ALL SEQUENCES` + matching default privileges (identity/serial safety, as in the M0 spike). (c) `DROP POLICY IF EXISTS` before each `CREATE POLICY` so the file is re-runnable. (The blanket table grant + default privileges of `0001_rls.sql` are undone by `0003_privileges.sql`; see "Review fixes" C4.)
3. **Search score (§4).** Full-text matches score `0.1 + ts_rank(...)`, ILIKE-only matches exactly `0.1`, so a token match always outranks a substring match (bare `ts_rank` is often < 0.1). Without `text`, score is `0`. Empty `statuses` = default `["active"]`; empty `filters` / blank `text` are ignored.
4. **Timestamps set by repos.** `updated_at` (records, view configs, pack settings) and `pending_changes.resolved_at` use `clock_timestamp()` (not `now()`), so an update in the same transaction as the insert still moves `updated_at` forward. Still app-set, no triggers.
5. **Unspecified repo details, decided:** `findByIdentity(pack, {})` → `[]` (no identity fields ⇒ nothing is a duplicate); malformed cursor → `InvalidCursorError`; cursor = base64url `[updated_at UTC with µs, id]` (a JS `Date` would drop Postgres µs and break keyset); `RecordRepo.update` / `PendingChangeRepo.resolve` on a missing (or other tenant's) id → `RecordNotFoundError`; non-UUID ids never reach SQL (`findById` → `null`). Limits and ordering are now pinned in the port (spec 03 §1, `REPO_LIMITS`); pending changes are ordered by `seq`. The repository errors are the shared `@core/domain` classes, re-exported by `@core/db`.
6. **Repos are invalidated** when `forTenant` settles (`TenantScope.close()`): a repository that escapes the callback throws instead of running outside the tenant transaction.
7. **Public API shape** (revised by review fix C5): `@core/db` exports `DrizzleUnitOfWork`, `createDb`, `closeDb`, `Db`, `DbTarget`, `authSchema` (Better Auth tables only — app tables are not exported, so app data is reachable only through repositories), `assertRuntimeRoleSafe`, and the errors `RecordNotFoundError`, `InvalidCursorError`, `StaleStateError`, `IdConflictError` (shared domain classes) and `UnsafeRuntimeRoleError`. **Not** exported: `withTenant`, `Tx`, `assertValidUserId`, driver helpers. `@core/db/testing` re-exports `withTenant` / `Tx` / `assertValidUserId` for RLS tests and provides `createPgliteDb(pglite)`. `runMigrations` / `MIGRATIONS_FOLDER` live in the `@core/db/migrate` subpath (reads files via `import.meta.url`, drives PGlite; keep it out of the Next bundle). A test pins the export list and asserts the main entry's module graph imports no `pglite` module.
8. **Test harness (§6).** PGlite has a single session that is always the superuser, so `db` and `ownerDb` share one connection; `db` is RLS-subject *only* inside `withTenant` / `uow.forTenant` (asserted: `current_user = 'app_user'`, `rolsuper = rolbypassrls = false`). `createTestDb()` additionally returns `uow` and `reset()` (truncate app tables + users); `rowsOf(result)` reads raw `execute()` rows driver-agnostically. The "SET ROLE denied without the grant" premise of 2(a) cannot be reproduced on PGlite (SET ROLE is checked against the session user, always `postgres`); `test/migrations.test.ts` instead runs the migrations as a non-superuser `CREATEROLE` role and asserts the membership (`SET TRUE`, `INHERIT FALSE`) exists.
9. **`packages/db/test/spike.test.ts` kept**: its RLS half is superseded by `test/rls.test.ts`, but its pgvector half documents the ADR-12 "add embeddings later" path and is not covered elsewhere.


## Decision (2026-12-06, post-M2): auth tables are off-limits to `app_user`

`app_user` must have **no** privileges on Better Auth tables (`user`, `session`, `account`, `verification`, `jwks`, `oauth_*`), except `SELECT (id)` on `"user"` if needed for FK checks (FK checks run as table owner, so likely not needed — verify). Better Auth always uses the owner/auth connection (`DATABASE_URL_MIGRATIONS ?? DATABASE_URL`). Implement as an explicit `REVOKE ALL ... FROM app_user` migration after the blanket grant, and change the default-privileges grant so future auth tables aren't auto-granted (or revoke per table in the auth-schema migration). Test: inside `withTenant`, `select * from session` / `jwks` fails with 42501.

## Review fixes (M1+M2 gate, 2026-12-06)

Migrations are **incremental** (nothing was regenerated): `0002_integrity.sql` is drizzle-kit generated (`pnpm db:generate --name integrity`) with its statements reordered by hand so the `UNIQUE (id, user_id)` targets exist before the composite FKs; `0003_privileges.sql` is hand-written (`drizzle-kit generate --custom`). `0000`/`0001` are untouched, so existing `pnpm db:dev` data directories upgrade in place.

- **C1 Audit trail.** app_user has no `DELETE` on `records` (archiving is a status change), nor on `record_revisions` / `pending_changes` / `user_pack_settings`; only `user_view_configs` keeps `DELETE` ("reset view"). `record_revisions → records` is `ON DELETE NO ACTION` (not `CASCADE`, which would erase the audit trail, and not `RESTRICT`, which is checked immediately and would make deleting a *user* fail): even the owner cannot delete a record that has revisions (23503), while `DELETE FROM "user"` cascades records + revisions + pending + configs + settings in one statement and passes the end-of-statement check. Tests: `test/integrity.test.ts` "C1 …".
- **C2 No cross-tenant FK oracle.** FK checks run as the table owner and ignore RLS, so `record_id → records(id)` accepted (and confirmed) another tenant's record id. Now `UNIQUE (id, user_id)` on `records` and `record_revisions`, and composite FKs `(record_id, user_id) → records(id, user_id)` and `(reverts_revision_id, user_id) → record_revisions(id, user_id)`: another tenant's id fails with 23503 exactly like a random UUID. `records.insert` with a taken id (own *or* another tenant's — the PK is global and unique violations are not hidden by RLS) maps 23505 to `IdConflictError` with a fixed message, so it does not distinguish the two. **M3:** ids are server-generated; the only caller-supplied id is the pre-allocated id of a pending create on approval. After `IdConflictError` the Postgres transaction is aborted — let it propagate.
- **C3 Role hardening.** `packages/db/sql/harden-app-user.sql` runs after **every** `runMigrations` (not a journal migration, so it re-applies after out-of-band changes): removes `SUPERUSER` / `BYPASSRLS` / `CREATEDB` / `CREATEROLE` if set (only if set — Postgres rejects a non-superuser owner, e.g. Neon's, that even mentions SUPERUSER/BYPASSRLS) and revokes membership in `pg_read_all_data` / `pg_write_all_data` / `neon_superuser` if present. `assertRuntimeRoleSafe(db)` checks `session_user` and `current_user`: not superuser, not BYPASSRLS, not a member (`pg_has_role … 'MEMBER'`) of those roles where they exist; throws `UnsafeRuntimeRoleError(problems)`. M4a calls it at startup in production. It fails by design against `pnpm db:dev` (pglite-socket is always the superuser) and against owner connections. Tests: `test/runtime-role.test.ts` (uses `SET SESSION AUTHORIZATION app_user` on PGlite; `RESET SESSION AUTHORIZATION` is a no-op there).
- **C4 Auth tables off-limits** (implements the Decision above). `0003_privileges.sql` revokes 0001's default privileges, revokes everything on every table/sequence in `public`, then grants per app table (§2). FK checks into `"user"` need no grant (they run as the owner) and identity columns need no sequence grant — verified by the suite. **Every future app table must be granted explicitly in its migration** (and get RLS ENABLE + FORCE + `tenant_isolation`). Catalog tests (`test/integrity.test.ts` "C4 …"): every table in `public` app_user has any table/column privilege on is one of the five app tables with RLS enabled + forced; no privilege on any auth table, any sequence, no default ACL; the exact per-table grant set; `select * from session|jwks|user|account|verification|oauth_access_token` inside `withTenant` → 42501; a newly created table is not auto-granted.
- **C5 Encapsulation.** See item 7 above.
- **C6 Drivers / bundling.** `createDb({ url })` only (neon-serverless or node-postgres); the PGlite branch moved to `@core/db/testing` (`createPgliteDb`) and `@core/db/migrate` (`runMigrations({ pglite })`, used by `db:dev`). Both pools get `pool.on("error", …)` that logs via `console.error` (message only) instead of crashing on idle-client errors. `apps/web/next.config.ts` adds `serverExternalPackages: ["@electric-sql/pglite", "pg", "ws"]`.
- **C7 FTS index dropped.** `records_search_tsv` was unusable: the `fts OR ilike` predicate cannot use a GIN FTS index, and per-user corpora are small (`records_user_pack_status_idx` narrows to the tenant). `records_data_gin` stays (filters use it). Re-add an FTS index only together with a query shape that can use it.
- **Port contract (A1–A6)** — both adapters run the same assertions in `@core/domain/testing` `repoContractTests`: limits from `REPO_LIMITS` (records.list 50/100, search 20/50, revisions.listForRecord 50/500, listRecent 20/200, pending.list 50/200; `clampLimit` truncates and clamps to ≥ 1); scoring as in §4; malformed/tampered cursor → `InvalidCursorError` (Drizzle validates regex + `Date.parse` round trip before SQL, so `2026-13-45T99:99:99.000000Z` no longer aborts the transaction with 22008); `findByIdentity` matches only `jsonb_typeof = 'string'` values, comparing `lower(regexp_replace(v, <JS trim whitespace set>, ''))` against the JS-trimmed, lower-cased input (`btrim` only strips ASCII spaces; case folding of non-ASCII depends on the DB locale and is not contractual); `pending.resolve` is `UPDATE … WHERE id = $1 AND status = 'pending' RETURNING` — 0 rows → `RecordNotFoundError` if absent, else `StaleStateError` (a concurrent second resolver blocks on the row lock, re-checks and loses).
- **`pending_changes.seq`** (addition): `GENERATED ALWAYS AS IDENTITY`; `list` / `listPendingForRecord` order by it. `created_at` ties are common (same transaction; PGlite's clock has millisecond resolution), which made pending order — and therefore the re-merge order of pending updates on approval — nondeterministic (observed as a flaky contract test).

## Changes (E2E review, 2026-12-06)

Migration `0004_user_settings.sql` (drizzle-kit generated for the DDL, hand-written tail for grants/RLS — the C4 rule "every future app table is granted explicitly in its migration and gets RLS ENABLE + FORCE + `tenant_isolation`"):

```sql
CREATE TABLE user_settings (                      -- per-user, pack-independent settings (ADR-13 amendment)
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  allow_chat_approvals boolean NOT NULL DEFAULT false,   -- opt-in for resolve_pending (MCP Apps card)
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON user_settings TO app_user;   -- no DELETE: created on first save, then updated
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY; ALTER TABLE user_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_settings FOR ALL USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));

ALTER TABLE record_revisions ADD COLUMN approved_via varchar(16)
  CHECK (approved_via IN ('dashboard','chat'));   -- set only on revisions written by approving a pending change; null = direct write
```

- **Why `approved_via`:** approval revisions are attributed to the agent whose content they carry (`actor = 'agent'`, `actor_detail` = the agent's client name for dashboard approvals), so a dashboard approval was indistinguishable from a direct agent write ("looks like the agent just updated the record"). Chat approvals were recognisable only by the `" via:app"` actor-detail suffix. The column is the minimal field that makes both explicit; existing rows stay `null` (the UI still treats a `" via:app"` suffix as a chat approval).
- **Repo:** `DrizzleUserSettingsRepo` (`get()` → defaults when no row; `update(p)` → `INSERT … ON CONFLICT (user_id) DO UPDATE` of the given keys only, `updated_at = clock_timestamp()`; empty patch → `ON CONFLICT DO NOTHING`; returns the stored settings). `DrizzleRevisionRepo.insert` writes `approvedVia ?? null`; the mapper reads it back.
- **APP_TABLE_NAMES** now lists six tables (`… user_pack_settings, user_settings`); the harness truncates it. Tests extended: `test/rls.test.ts` (all RLS cases for `user_settings`), `test/integrity.test.ts` (C1: no DELETE incl. `user_settings`; user delete cascades it; C4 catalog: the six RLS tables, exact grant set `user_settings: INSERT,SELECT,UPDATE`), `test/harness.test.ts` (six tables with ENABLE + FORCE + policy), `test/repos.test.ts` (rollback covers `user_settings`), and the shared `repoContractTests` (user settings defaults / partial update / per tenant / rollback; `approvedVia` round trip) on both adapters.

## Change (2026-12-07): demo recipe photos

No schema or migration change (`photo` is a JSON field of the Recipes pack, spec 01). The demo seed now gives 12 of its 15 recipes a photo bundled with the app (`apps/web/public/recipe-photos/`, credits in `CREDITS.md` there).

- **Manifest:** `packages/db/scripts/seed/recipe-photos.ts` maps seed keys to `{ file, alt, author, license, page }`, one line per pick, so the owner can swap a photo by replacing the file and editing one line (plus its `CREDITS.md` row). Red Lentil Dal, Miso-Glazed Salmon and Lemon Drizzle Cake have no photo on purpose (no good, freely licensed photo; the mixed grid is also the fallback's test). Superseded by round 2 below: every recipe record now has a photo.
- **How photos enter the story** (`withRecipePhotos` in `demo-data.ts`): photos are set in the dashboard, never by an assistant (recipes skill). A recipe the user wrote carries its photo in the create; an agent-captured recipe gets it in a user ("dashboard") update right after its approval step, on the same simulated day; a recipe still pending in the Inbox gets none. So no agent revision and no pending change ever contains a photo.
- **Sourcing** (done once, by hand, not at seed or run time): Wikimedia Commons via the keyless MediaWiki API with a generic User-Agent; public domain / CC0 / CC BY only; downloads checked by MIME and magic bytes, cropped, resized to 1200 px wide and re-encoded with `sips` (JPEG, metadata dropped; checked for GPS/EXIF/XMP), ≤ 200 KB each, 2.34 MB in all. The seed itself never touches the network.
- Tests (`test/seed.test.ts`): every seeded photo parses, its file exists, is ≤ 200 KB and is credited in `CREDITS.md`; every manifest file exists; at least two recipes have none; no non-user revision adds a photo and no pending change carries one.

## Change (2026-12-07, round 2): photo-first demo set

No schema or migration change. Every demo recipe now has a photo that shows that dish, except the suggestion still waiting in the Inbox (an assistant's write never carries a photo, and the seed keeps that rule).

- **Replaced recipes** (no photo or a mismatched one): Red Lentil Dal → **Beef Pho** (vietnamese; same story slot: captured by the assistant, approved, bookmarked, rated 4, with macros), Lemon Drizzle Cake → **Buttermilk Pancakes with Berries** (american; written by the user, bookmarked, rated 5), Miso-Glazed Salmon → **Paella Valenciana** (spanish; the staged recipe create in the Inbox). **Renamed to match their photo:** Overnight Oats → Muesli with Yoghurt and Berries (the photo was muesli), Chicken Katsu Curry → Pork Katsu Curry (the photo is a pork cutlet; photo replaced in round 3), Mushroom Risotto → Mushroom and Leek Risotto; their ingredients and steps follow. Thai Green Curry, Pad Thai and Chana Masala got new photos of the dish as written (chicken green curry, pad thai with garlic chives, chana masala with naan); the beef green curry photo is gone. Seed keys: `muesli`, `pho`, `pancakes`, `paella`. Still 15 recipes, 4 pending changes, one archived recipe (Banana Bread), the same step kinds.
- **Files:** 14 photos, 3:2, 2000 × 1333 JPEG, ≤ 350 KB (was 1200 px wide, ≤ 200 KB): the recipe page shows a photo up to about 690 CSS px wide, so 2x needs ~1400 px and the optimizer resizes from there. Every file has a new name, so an image-optimizer cache or a database seeded with the old set cannot show a stale picture under a reused path.
- Tests (`test/seed.test.ts`): every seeded recipe record (14, the archived one included) has a photo, each its own file, ≤ 350 KB, credited, 2000 × 1333 JPEG (SOF header); the bundled files are exactly the manifest's (no orphans); the rules about who sets photos are unchanged.

## Change (2026-12-08, round 3): two photos replaced

No schema change. From an independent review of round 2:

- **Pork Katsu Curry:** the round-2 photo cut the cutlet off at the top edge. Now `pork-katsu-cutlet.jpg` from Commons "Katsu-curry 002.jpg" (Ocdp, CC0 1.0), filed under "CoCo Ichibanya pork cutlet curries", so the recipe name and the alt text ("a sliced breaded pork cutlet on rice …") claim only what its page states. The crop starts just below the restaurant's name on the plate rim and keeps the whole cutlet in frame, with headroom.
- **Buttermilk Pancakes with Berries:** the round-2 photo came from Unsplash with Commons' "Images from Unsplash (review needed)" tag; its CC0 depends on an unverified publication date. Now `buttermilk-pancakes-compote.jpg`, "Buttermilk pancakes, crème fraiche, berry compote, fresh berries & maple syrup - Malt Cafe 2026-04-22.jpg" (Andy Li, CC0 1.0, self-published). The recipe follows the photo: a mixed-berry compote between the layers, crème fraîche, sliced strawberries and maple syrup (one new first step: the compote).
- New file names (the optimizer caches by path); the old two files are deleted. Picks are checked for "review needed" licence tags; none of the 14 has one (the Flickr imports are bot-verified or FlickreviewR-reviewed).
- Licence labels: "CC0 1.0" in the manifest (so on the credit line) and in `CREDITS.md` (round 2 mixed "CC0" and "CC0 1.0").
- Run `pnpm db:seed --reset` to refresh an existing demo account.

## Change (2026-12-08, round 4): pancakes photo

- **Banana Blueberry Pancakes** (was Buttermilk Pancakes with Berries): the round-3 photo had diners' hands, cutlery and a sweater across its top third and a skewer standing up, and a crop below the hands would cut off the dish. Now `banana-blueberry-pancakes.jpg` from Commons "American Pancakes with banana and blueberries - Jonny's Goring Bar & Kitchen 2026-01-29.jpg" (Andy Li, CC0 1.0, self-published, no review tags), cropped to the plate. The recipe follows the photo: banana and blueberries, icing sugar, a jug of maple syrup (the compote step is gone); same seed key `pancakes`, same story slot. The round-3 file is deleted. Run `pnpm db:seed --reset`.

## Change (2026-12-08): media table and uploaded demo photos (spec 07)

- **Migration `0005_media.sql`**: table `media` (id, user_id → user ON DELETE CASCADE, record_id, status `uploading|ready|deleting`, three object keys, content_type, bytes, width, height, created_at, attached_at, detached_at), `UNIQUE (id, user_id)`, composite FK `media_record_fk (record_id, user_id) → records(id, user_id)` (no action: records are archived, never hard-deleted; a user's records and media go together by the user cascade) so a photo can never point at another tenant's record, CHECKs on status and bytes, indexes `(user_id, status, created_at)` and `(record_id)`. Object keys are `u/<user_id>/<random token>/{s,m,l}.webp` (domain `mediaKeys`; the store adapters refuse any other shape). Hand-written: `GRANT SELECT, INSERT, UPDATE, DELETE` to `app_user` (DELETE is needed: GC removes rows), RLS **ENABLE + FORCE**, policy `tenant_isolation` like every app table. `APP_TABLE_NAMES` has 7 entries.
- **`DrizzleMediaRepo`** (`src/repos/media-repo.ts`) implements the domain `MediaRepo`; every query also filters by the bound user id. `lockForUpload()` takes `pg_advisory_xact_lock(hashtextextended('media-upload:<user>', 0))` so concurrent uploads of one user cannot overshoot the quota. Repo contract tests (`@core/domain/testing`, `describe("media")`), RLS tests (cross-tenant SELECT/INSERT/UPDATE/DELETE, FK oracle), grants and cascade tests updated.
- **`listUserIds(ownerDb)`** (owner connection) feeds `pnpm media:gc` (`scripts/media-gc.ts`), which runs `MediaService.collectGarbage` per user.
- **Seed:** the 14 demo JPEGs moved from `apps/web/public/recipe-photos/` to `packages/db/scripts/seed/photos/` (with `CREDITS.md`); `recipePhoto()` returns a `seed-photo:<file>` placeholder that `seedDemo` replaces by uploading the file through `MediaService.upload` (sharp, the configured store) just before the step that writes the recipe, so photos go through the same pipeline and the write path as a dashboard upload. `seedDemo` takes `media: { store, processor }`; `scripts/seed.ts` builds them from `parseMediaConfig` (`MEDIA_STORE`, `MEDIA_LOCAL_DIR`, `R2_*`). `--reset` runs `MediaService.purgeUser` (objects, then rows) for the demo user before deleting it. `apps/web/public/recipe-photos/` and its `/recipe-photos/` serving are gone.

## Change (2026-12-08): link previews (spec 08)

- Migration `0006_link_previews.sql`: table `link_previews` (`id`, `user_id`, `record_id`, `url`, `status`, `failure`, `title`, `site_name`, `description`, `final_url`, `image_url`, `photo_state`, `image_media_id`, `attempted_at`, `fetched_at`, `created_at`), unique `(user_id, record_id, url)`, composite FKs `(record_id, user_id) → records` (NO ACTION: records are archived, never deleted; the user cascade removes both) and `(user_id, image_media_id) → media` `ON DELETE SET NULL (image_media_id)`; RLS `ENABLE` + `FORCE` with the standard `tenant_isolation` policy; `app_user` gets SELECT/INSERT/UPDATE/DELETE (DELETE prunes rows of old links). Table `link_fetch_attempts` (`id`, `user_id`, `attempted_at`; one row per page fetch started, for the per-user limit; SELECT/INSERT/DELETE, no UPDATE; RLS ENABLE + FORCE). `APP_TABLE_NAMES` has 9 tables.
- `record_revisions.actor` CHECK now allows `'system'` (with `'agent'`, `'user'`): server-initiated writes (the photo from a link) are attributed to the system, `actor_detail = 'link-preview'`.
- Repository `DrizzleLinkPreviewRepo` (`find`, `claim` as an upsert, `update`, `lockForFetch` = `pg_advisory_xact_lock` per user, `recordAttempt` / `countAttemptsSince` on the attempt log, `pruneOtherUrls`); both adapters pass the shared repo contract.
- Seed: four recipes link to real recipe sites (Serious Eats, Bon Appétit, Maangchi, NYT Cooking; Paella, still pending, to BBC Good Food). Previews come from bundled fixture pages (`packages/db/scripts/seed/link-pages/`, text written for this project), never the network. Shakshuka's page declares nothing, so it shows the plain link. Which recipes have photos is unchanged.

## Change (2026-12-08): demo sessions (spec 09)

- Migration `0007_demo_sessions.sql`: `session.read_only boolean NOT NULL DEFAULT false` (Better Auth `session.additionalFields.readOnly`, `input: false`) and a partial index `session_read_only_ip_created_idx (ip_address, created_at) WHERE read_only` for the per-address entry count. `ip_address` of a demo session holds `h:` + an HMAC of the visitor's network (or `unknown`), never the raw address (spec 09 D8, 2026-12-09). No grants: `session` stays owner-only like every Better Auth table (app_user is denied, tested).
- Owner-connection queries in `src/demo-sessions.ts`, exported from the main entry: `findUserIdByEmail`, `findUserEmail`, `demoSessionEntriesSince(db, ip, since)` (read-only rows created strictly after `since`), `deleteExpiredDemoSessions(db, now, createdBefore)` (read-only rows expired or older than the demo lifetime).
