# Public read-only demo

Visitors can look around a seeded Kibako without an account: `/demo` signs them in to the demo account with a **read-only** session. Every write is refused on the server, and the UI answers each write control with "This is a demo. Run your own Kibako to keep notes.", linking to [self-hosting](self-hosting.md). Design and rules: spec 09.

A server with the demo on shows a landing page (`app/welcome`) to a visitor without a session at `/`; its main action is "Look around the demo", and "Exit demo" comes back to it.

With `SIGN_UP=owner` (the production default) such a server is a **showcase**: it has no accounts of its own. Every sign-up is refused, `/sign-in` and `/sign-up` lead back to the landing page, and an expired demo session lands there too. Keep your own Kibako on a separate deployment. A hosted server for several people (`SIGN_UP=open`) can run the demo alongside its normal sign-in.

## Turning it on (Vercel)

1. **Seed the demo account** in the database the deployment uses. This is a one-off and is never automatic:

   ```bash
   DATABASE_URL=<app_user url> DATABASE_URL_MIGRATIONS=<owner url> \
   SEED_PASSWORD=<12+ random characters> pnpm db:seed
   ```

   The account is `demo@example.com` unless you set `SEED_EMAIL`. While the demo is on, nobody can sign in to it with this password, the owner included. It is still required on Neon, so that the account never has a guessable password if the demo is switched off later.

2. **Set the environment variable** under Project → Settings → Environment Variables (Production), then redeploy:

   | Variable | Value |
   |---|---|
   | `DEMO_ACCOUNT_EMAIL` | `demo@example.com` (the seeded account's email) |

   This variable is the only switch. With it unset, `/demo` is a 404 and the sign-in page shows no demo link.

3. **Check `CRON_SECRET`** is set (see [deploying.md](deploying.md)). The daily `/api/cron/media-gc` run also deletes expired demo sessions. Each visit to `/demo` cleans up as well, so the cron is only a backstop.

## How it behaves

- **Sessions:** a demo session lasts at most 1 hour from when it started. Nothing can extend it, and its cookie ends when the browser closes. "Exit demo" deletes it.
- **Rate limit:** at most 10 demo sessions in 10 minutes from one network: one IPv4 address, or one IPv6 /64. Past that, visitors see "Give it a few minutes". Requests with no usable address share a separate bucket of 5 per 10 minutes. The session table never stores the address itself, only a keyed hash of it (keyed with `BETTER_AUTH_SECRET`).
- **Search engines:** demo responses and pages are `noindex`.
- **What is refused:**
  - every write: records, undo, inbox, views, settings, photos, link-preview refresh;
  - account, session and email changes;
  - linking a GitHub (or any other) account to the demo account. Better Auth would otherwise link a GitHub account whose verified email matches. Other users can still link accounts;
  - connecting an MCP assistant. The consent page says "Run your own Kibako to connect an assistant".
- **Visitor data:** nothing per visitor is written to the demo account's data. The only rows a visitor creates are their own session rows.

## Trusting the address, and a WAF rule

The per-network limit trusts the first `X-Forwarded-For` entry (else `X-Real-IP`):

- **On Vercel** this is safe: the edge sets these headers itself and overwrites whatever the client sent.
- **Self-hosted**, run the app behind your own reverse proxy and have it set `X-Forwarded-For` (or `X-Real-IP`) to the client address, replacing any incoming value. Without that, a visitor can claim any address and get a fresh bucket each time. Never expose `next start` directly with the demo on.

The limit lives in the app and only counts sessions that were started. For abuse at volume, also add a **Vercel WAF rate-limit rule** (Project → Firewall → Add rule):

- **If** the request path equals `/demo`;
- **Then** rate-limit to about 20 requests per 60 seconds per IP, and deny when exceeded.

This stops floods at the edge before they reach the function or the database.

## Recovery

If the demo data ever needs a clean start (for example after editing it yourself with the demo switched off), re-create the account:

```bash
DATABASE_URL=… DATABASE_URL_MIGRATIONS=… SEED_PASSWORD=… pnpm db:seed --reset
```

On Neon this also needs `SEED_ALLOW_REMOTE_RESET=1`. `--reset` deletes and re-creates **only** that account, photos included. The new account has a new id, and visitors' open demo sessions end with the old one. Keep `DEMO_ACCOUNT_EMAIL` unchanged.

To make changes to the demo content yourself, unset `DEMO_ACCOUNT_EMAIL`, redeploy, sign in with the seed password, make your edits, then set the variable again.

## Locally

Add `DEMO_ACCOUNT_EMAIL=demo@example.com` to `apps/web/.env.local` and run `pnpm db:seed` against `pnpm db:dev`. Then open <http://localhost:3000/demo>.

References to "spec NN" point to the design specs (retired; read them with `git show 548e3cf:docs/specs/<file>`).
