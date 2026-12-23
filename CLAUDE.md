# Kibako

AI-managed second brain: agents write typed records into Domain Packs through an MCP server (7 model-visible tools, plus the app-only `resolve_pending` behind the user's opt-in); people browse, edit and undo in a Next.js 16 dashboard.

`apps/web` (Next.js, server actions, `/api/mcp`, composition root `lib/server/container.ts`) · `packages/domain` (pure TS + zod: packs contract, views, validation, write policy, ports, services) · `packages/packs` (People, stored type `relationships`; Recipes, Articles, Shelf, Memory) · `packages/db` (Drizzle, RLS, repos, PGlite harness) · `packages/media` (photo stores, sharp, SSRF-safe link fetcher) · `tooling/repo-checks` (architecture/convention checks).

The same views over an Obsidian vault, with markdown as the only copy (`docs/obsidian.md`): `packages/vault` (types, notes, every rule on assistant writes) · `apps/obsidian` (plugin) · `apps/vault-server` (MCP, local and hosted) · `apps/vault-site` (public site) · `tooling/view-bundle` (bundles `apps/web` views for both).

`pnpm check` (biome + typecheck + all tests, including the architecture and convention checks) must pass. `pnpm e2e` is separate (own servers on :3210/:5434). `pnpm db:dev`, `pnpm db:seed`, `pnpm db:generate`.

## Judgment calls the checks can't make

- Business rules go in domain services; MCP tools and server actions only parse, authenticate, call one service, map the `Result`. Expected failures are `Result`s (throw `ServiceAbort` inside `forTenant` when the transaction must roll back).
- Add freely, never destroy: any new agent path that overwrites, removes or archives must stage a pending change. Privilege checks use `isUser(actor)`; unknown actor kinds get agent behaviour.
- A new service/repo method is refused for the read-only demo until listed in `access/read-only.ts`; list it only if it truly writes nothing.
- Refuse fields an agent may not touch with a Validation Gate error, never strip them silently.
- No network I/O inside a tenant transaction or a request someone waits on (the explicit Refresh preview button is the one exception); no caching or dedup across tenants.
- Agent-facing copy (`.describe()`, pack skill) and people-facing copy (`fieldHints`, `dashboardLead`) are separate. People is a memory aid, not a CRM: never claim how long since someone was contacted.
- UI: read `DESIGN.md` before a new visual surface or a redesign. A calm recipe box, not an admin console. Reuse `PageHeader`, `BackLink`, `EmptyState`, `NavLink`, `Button busy`; colours only from tokens in `globals.css`; one primary action per view; sentence case; empty states name the next step.
- Share per-request reads via `lib/server/reads.ts` and run independent reads with `Promise.all`.
- Next.js 16 differs from older versions: check `apps/web/node_modules/next/dist/docs/` before using an unfamiliar API.
