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

## Design skills (project-level, `.claude/skills/`)

- `impeccable`: critique / polish / quieter / typeset / harden / audit playbooks for existing UI. Installed **without** its launcher binary and hooks, so follow its "Launcher unavailable" path: read DESIGN.md / PRODUCT.md if present. For screenshots, use Playwright headless against an isolated `db:dev` + `next dev` (see `docs/development.md`, "Screenshots of the running app"; never the user's :3000/:5433). Read `reference/craft-floor.md` before any UI edit.
- `web-design-guidelines` (Vercel): run as a pre-ship review of changed UI files; findings in `file:line` form.
- Both are third-party markdown pinned at the commit in each folder's `UPSTREAM_COMMIT`. The app's own rules (CLAUDE.md, specs, `globals.css` tokens) win where they conflict.
