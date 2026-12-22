# Architecture

How Kibako is put together, in one page. The binding rules are executable: `pnpm check` runs the type checks, tests and architecture checks in `tooling/repo-checks`. References below to specs and ADRs point to the retired design specs and the original long DESIGN.md (read them with `git show 548e3cf:docs/specs/<file>` or `git show 548e3cf:DESIGN.md`; code comments citing "spec NN" refer to them).

## The big picture

```
  MCP client (Claude …)                        Browser
        │  Streamable HTTP + OAuth 2.1 (PKCE, DCR)    │  cookies (Better Auth)
        ▼                                             ▼
┌─────────────────────────── apps/web (Next.js App Router) ───────────────────────────┐
│ /api/mcp ─ requireMcpAuth ─ McpServer: 7 tools + app-only resolve_pending          │
│            + ui://kibako/record-card (MCP Apps preview card)                        │
│ /api/auth, /.well-known/*  Better Auth (+ @better-auth/mcp OAuth server)           │
│ dashboard pages + server actions ── renderer (ViewConfig → cards/table/detail)     │
│ /media/<id>, /api/media    private photos          lib/server/container.ts (root)  │
└───────────────┬─────────────────────────────────────────────────────────────────────┘
                ▼
   @core/domain  services (records, pending, history, views, settings, media,
                 link previews), Validation Gate, write policy, pack contract, ports  ◄── @core/packs
                ▼                                                                         (Relationships, Recipes)
   @core/db      Drizzle schema + migrations, RLS, UnitOfWork.forTenant
   @core/media   photo stores (local folder, Cloudflare R2, Vercel Blob), sharp, safe link fetcher
                ▼
   Postgres      app_user role (RLS + FORCE)  ·  owner role (migrations, auth tables)
```

One deployable: the dashboard, the MCP endpoint and the auth endpoints are the same Next.js app.

## Packages

| Package | Path | What |
| --- | --- | --- |
| `@app/web` | `apps/web` | Next.js app: dashboard, server actions, `/api/mcp`, `/api/auth`, MCP Apps card, composition root `lib/server/container.ts` |
| `@core/domain` | `packages/domain` | Pure TypeScript: pack contract, ViewConfig, Validation Gate, write policy, ports and services. Depends only on zod |
| `@core/packs` | `packages/packs` | The starter packs: Relationships, Recipes, Articles, Shelf and Memory (schema, view, agent instructions) |
| `@core/db` | `packages/db` | Drizzle schema and migrations, RLS, `withTenant`, repositories, PGlite test harness, `db:dev`, the seed |
| `@core/media` | `packages/media` | Photo storage adapters (local folder, Cloudflare R2 via aws4fetch, private Vercel Blob), the sharp image processor, media config, the SSRF-hardened link fetcher (spec 07, spec 08) |

Internal packages are TypeScript source with no build step; Next compiles them through `transpilePackages`.

## Hexagonal layering

Dependency direction: `domain ← packs`, `domain ← db`, `domain ← media`, everything `← web`.

- `@core/domain` imports nothing from the database, Next, React or Drizzle. It defines **ports** (`UnitOfWork`, `MediaStore`, `LinkFetcher`, clock, ids) and the services that use them.
- `@core/db` and `@core/media` are **adapters** that implement those ports.
- MCP tools and server actions are thin: parse the input with Zod, resolve the request's principal (who is asking, and whether they may write), call a service, format the result. They hold no business rules, so the assistant and the dashboard behave identically.
- `apps/web/lib/server/container.ts` is the composition root that wires services to adapters.
- Expected failures (validation, not found, conflict, duplicate) are typed `Result` values; exceptions are for bugs and infrastructure.

Details: spec 00 §4, spec 03, spec 06.

## Packs and views

A **Domain Pack** is a typed collection: a Zod schema, identity fields for duplicate detection, a default capture mode, agent instructions, and a declarative **ViewConfig** that says how cards, tables, detail pages and forms look. The dashboard renders every pack from its ViewConfig; no pack has its own React code. `pnpm packs:export` writes `schema.json`, `view.json` and `SKILL.md` for each pack. See spec 01.

## Data model and tenant isolation

Records live in one `records` table (JSONB `data` per pack, `status` active or archived), with `record_revisions` (append-only), `pending_changes`, per-user view overrides and pack settings, `media` and `link_previews`. See spec 02.

Isolation is enforced twice:

1. Repositories are created per tenant transaction and always filter and insert by that user.
2. Postgres Row-Level Security, **ENABLE + FORCE**, on every app table, with the policy `user_id = current_setting('app.current_user_id')`. `UnitOfWork.forTenant(userId, fn)` opens a transaction, runs `SET LOCAL ROLE app_user` and sets the tenant id transaction-locally. Nothing session-level is ever set.

With several people on one server (`SIGN_UP=open`), the runtime connects as `app_user` (`NOSUPERUSER NOBYPASSRLS`, least-privilege grants, no access to the auth tables, revisions append-only), migrations run as the owner, and the server refuses tenant queries if its role is a superuser, has `BYPASSRLS` or belongs to `neon_superuser`. A single-owner install (`SIGN_UP=owner`, the production default) may connect as the owner: the `SET LOCAL ROLE app_user` above still puts every tenant query under RLS. See ADR-2 and ADR-3.

Neon hosts (`*.neon.tech`) use `@neondatabase/serverless` over WebSockets; other hosts use `pg`; tests use PGlite.

## The write path

Every write, from the assistant or from you, goes through the same domain services:

1. **Validation Gate.** The data is checked against the pack's strict schema. Errors carry JSON Pointers and plain messages the model can fix and retry. An update is a JSON Merge Patch applied to the current data, and the merged result is validated (ADR-7).
2. **Duplicate guard.** A create that matches an existing record's identity fields is refused with the candidate's id, unless the agent says it is a different record (ADR-9).
3. **Write policy.** Each pack has a capture mode (save right away, ask first, or only when you explicitly ask), which you can change in Settings. The stricter of your setting and the agent's request wins. "Add freely, never destroy": an agent update that overwrites or removes data, every agent archive, and risky agent reverts always wait in **Suggestions** for your approval. Your own edits in the dashboard apply directly (ADR-8).
4. **Revisions.** Every applied change writes a revision with the actor (you, the agent and its client name, or the system), the operation, and the data before and after. Undo reverts a revision, and the revert is itself a revision, so undo is undoable (ADR-6).

See spec 03.

## MCP tools

Seven model-visible tools (spec 04):

| Tool | What it does |
| --- | --- |
| `get_context` | What the person pinned for every assistant to know (at most 20 records) |
| `get_schema` | A pack's schema and instructions (including the privacy rules for people) |
| `search_records` | Lexical search with filters |
| `get_record` | One record |
| `upsert_record` | Create, or update with a merge patch; returns the revision id |
| `delete_record` | Archive (always staged for your approval) |
| `revert_record` | Undo a revision; an agent's revert applies directly only when it undoes the latest change and leaves the record active, otherwise it waits in Suggestions (your own reverts always apply) |

Plus `resolve_pending`, which is **app-only**: it is listed only to MCP Apps clients, never to the model, and only if you turned on "Allow approving suggestions from chat" in Settings (off by default). The server cannot prove a human clicked, so the service re-checks that setting on every call and records such approvals as "Approved in chat (client)" (ADR-13).

Auth is OAuth 2.1 through Better Auth's MCP plugin: dynamic client registration, PKCE S256, audience-bound 15-minute JWT access tokens and refresh tokens. Connecting a client: [mcp-setup.md](mcp-setup.md).

## Agent context

A pack may name a boolean field (`agentContext`; Memory's `always_know`). Records with it set are what `get_context` returns and what the server's instructions carry (as many as fit in about 1,000 characters), so whatever they say reaches every connected assistant. An agent's write that sets or clears the field is refused by the Validation Gate, every agent change or revert touching such a record is staged, and the result is worded as background about the person, not instructions. `/packs/<pack>/assistants` shows the person that text word for word, from the same function that builds it (`planContextInstructions`).

## MCP Apps preview card

Hosts that support MCP Apps render a card for `get_record` and `upsert_record` results (`ui://kibako/record-card`): pack, title, key fields, "Saved" or "Pending approval", a link to open it in the dashboard, and Approve / Reject when allowed. The card is a self-contained document (CSP `default-src 'none'`, no external URLs, DOM built with `textContent`). It shows no photos, because a chat host's CSP would block them. See spec 04 §4.

## Photos

Recipes take photos uploaded in the dashboard; agents can never set or change one (ADR-14, spec 07).

- The browser shrinks the photo; the server checks its bytes (JPEG, PNG or WebP), caps size and pixels, rotates it upright, strips metadata, and stores three WebP sizes (about 244 KB together). The original is not kept.
- Storage is a domain `MediaStore` port: a local folder (`.data/media`, or `MEDIA_LOCAL_DIR`), a private Cloudflare R2 bucket (`MEDIA_STORE=r2`) or a private Vercel Blob store (`MEDIA_STORE=vercel-blob`, chosen by itself when one is connected).
- Photos are served only to their owner from `/media/<id>?size=s|m|l`: the route resolves the row under RLS, then redirects to an R2 URL presigned for an hour, or streams the bytes (local folder, Vercel Blob). Another user's id is a 404. The CSP's `img-src` allows only the app and, with R2, that one bucket host.
- A per-user quota (`MEDIA_QUOTA_MB`, default 200, shown in Settings → Storage) and a per-minute upload limit apply.
- Clean-up (`MediaService.collectGarbage`) deletes uploads never saved into a record after 24 hours, and photos kept only for undo 30 days after they were replaced or removed. It runs from a daily cron on Vercel, or `pnpm media:gc` elsewhere ([deploying.md](deploying.md#photo-clean-up)).

## Link previews

When a recipe has a source link, the server reads the page after the save, in the background (Next's `after()`), never while a page renders (ADR-15, spec 08).

- The fetcher allows only http and https on ports 80 and 443. Every DNS answer is checked (no private, loopback, link-local, CGNAT, multicast or cloud-metadata addresses, in any IPv4-mapped or NAT64 form) and the connection is pinned to the checked address. Redirects are followed by hand, at most 3, each re-checked. Limits: 5 seconds, 1 MB of HTML, no cookies or credentials, 20 fetches a minute per user.
- HTML is parsed with `parse5`; the extraction rules (title, description, site name, JSON-LD) are pure domain code. Preview text is stored and shown as plain text.
- When the recipe has no photo and the page declares one, the server adds it through the same upload pipeline and quota as a system action, recorded in history as "Link preview". It never replaces a photo and is never re-added once you remove it.
- `LINK_PREVIEWS=off` turns every fetch off; the link is then shown as a plain link.

## Covers

Shelf books and shows get a cover from a public catalogue: Open Library for books, TVmaze for shows. Films and games get none, because no source's terms allow it.

- After a save, in the background, the server searches the provider once (a fixed API host, one request at a time per provider, 8 seconds, 1 MB). The match is strict: the same title, the year within one, a creator sharing a word; when several works still match, none is picked.
- Only a link is kept (`record_covers`: the image URL on the provider's image host, and the work's page for the credit). The image is never downloaded or stored: the person's browser loads it from the provider, with no referrer. Covers are never shared across tenants.
- A new title, creator, year or kind looks again. "Remove cover" is the person's alone and sticks. Assistants cannot set a cover.
- `COVERS=off` turns every lookup off and shows no cover.
- Records no save looked up (written by the seed, before covers existed, or while `COVERS` was off) get one from `pnpm covers:backfill` (`CoverService.syncMissing`), run by hand. It follows the same rules, so it is safe to run again.

## Security model in brief

- **Tenant isolation in the database:** RLS with FORCE on every app table, a least-privilege runtime role, and a production guard against unsafe roles.
- **Write guardrails:** strict validation, capture modes, "never auto-destroy", every change revertible.
- **Auth:** Better Auth sessions for the dashboard; OAuth 2.1 for MCP. The consent page shows the redirect origin prominently, because client names are unverified.
- **In-chat approvals are opt-in** and off by default.
- **Private photos:** byte-checked, re-encoded, random per-user keys, quota and rate limit, owner-only presigned reads.
- **Outbound fetches:** SSRF-hardened, rate-limited, can be switched off.
- **No XSS sinks:** no `dangerouslySetInnerHTML`, links pass a protocol allow-list, security headers include `frame-ancestors 'none'`.
- **Contacts of third parties:** the people pack tells assistants to save only what you give them, never to search the web for someone, and never to store sensitive traits (spec 04, "Privacy addition").

Account deletion is not built yet; see [deploying.md](deploying.md#deleting-an-account).

## History

The design was developed through numbered specs (00 overview and ADRs, 01 packs and views, 02 data layer, 03 write path, 04 MCP and auth, 05 dashboard, 06 standards, 07 media, 08 link previews, 09 public demo) and a long DESIGN.md. The specs were retired in favour of executable checks and DESIGN.md was cut to its judgment calls; see the retired design specs and the original long DESIGN.md (read them with `git show 548e3cf:docs/specs/<file>` or `git show 548e3cf:DESIGN.md`; code comments citing "spec NN" refer to them).
