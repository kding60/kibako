# Kibako

Kibako — AI-managed structured second brain: agents write typed records into Domain Packs via a 6-tool MCP server (+1 app-only approval tool); humans browse/edit/undo in a Next.js dashboard.

**UI work:** read `DESIGN.md` (visual system, card content rules) first.

**Read before changing anything:** `docs/specs/00-overview-and-adrs.md` (architecture + ADRs), then the spec for the area you touch (01 packs/views, 02 data layer, 03 services/write path, 04 MCP/auth, 05 dashboard, 06 standards). Specs are binding; record deviations in the spec with rationale.

## Layout

- `apps/web` (`@app/web`) — Next.js App Router: dashboard, server actions, `/api/mcp`, `/api/auth`, composition root `lib/server/container.ts`.
- `packages/domain` (`@core/domain`) — pure TS: pack contract, ViewConfig, Validation Gate, write policy, ports, services. Depends only on zod.
- `packages/packs` (`@core/packs`) — Relationships + Recipes packs.
- `packages/db` (`@core/db`) — Drizzle schema/migrations, RLS, `withTenant`, repositories, PGlite test harness.

## Hard rules

- Dependency direction: domain ← packs, domain ← db, everything ← web. Domain never imports db/Next/React/Drizzle.
- Business rules live in domain services only — not in MCP tools, server actions, or components.
- Tenant data only via `UnitOfWork.forTenant(userId, fn)`; never let a `tx` escape.
- Zod-parse every external input. No `dangerouslySetInnerHTML`. No `any`.
- Expected failures → `Result`; exceptions → bugs/infra only.

## Commands

- `pnpm install` · `pnpm test` · `pnpm check` (biome + typecheck + tests) · `pnpm e2e` (Playwright, own servers on :3210/:5434; not in check) · `pnpm dev` · `pnpm db:dev` (local PGlite Postgres on :5433) · `pnpm db:seed` (demo account, idempotent; never automatic; `--reset` re-creates just that account) · `pnpm db:generate` · `pnpm db:migrate` · `pnpm packs:export`

## UI & routing rules (`apps/web`)

- Every async route segment under `apps/web/app/(app)/` must have its own `loading.tsx` (using `components/app/loading-skeletons.tsx`) so dynamic-param and sibling transitions (e.g. pack → pack, record → edit/history) show an instant skeleton instead of lagging on the previous page.
- Deduplicate shared per-request reads via `lib/server/reads.ts` (`React.cache()`) and parallelize independent fetches with `Promise.all` to avoid sequential DB waterfalls.
- Use shared chrome primitives (`PageHeader`, `BackLink`, `EmptyState`, `NavLink`) instead of ad-hoc headers or back links; pass `countLabel` to `PageHeader` when counting non-records.
- Record-scoped routes under `records/[id]/` render `<RecordNotFoundMessage>` inline on `NOT_FOUND` (never nested `notFound()`, which hides SSR text and pending Inbox links).
- Check `apps/web/node_modules/next/dist/docs/` before using Next.js 16 APIs (see `apps/web/AGENTS.md`).
