# Deploying Kibako: the full reference

For your own Kibako, start with [self-hosting](self-hosting.md): one click on Vercel, or your own server. This page is the long version, for when you want to choose each piece yourself, store photos in Cloudflare R2, or **host Kibako for several people** (`SIGN_UP=open`).

The setup below is written for **Vercel** (the Next.js app), **Neon** (Postgres) and **Cloudflare R2** (private photo storage). Any Node host and any Postgres 16+ will do.

### One owner, or several people

- **One owner** (`SIGN_UP=owner`, the production default): the app may connect as the database owner. Every query on your notes still runs as the restricted `app_user` role inside its transaction, so Row-Level Security applies either way. Steps 1.3 and the `app_user` URL below are optional.
- **Several people** (`SIGN_UP=open`): use two connections, and the app refuses to start without them:
  - the **owner** role, for migrations and the Better Auth tables;
  - the **`app_user`** role, for everything the app does at runtime. It is subject to Row-Level Security, so one user can never read another's data, even if a future query forgot its tenant ([architecture](architecture.md#data-model-and-tenant-isolation)).

## 1. Database (Neon)

1. **Create a Neon project** (Postgres 16+). Its default role (e.g. `neondb_owner`) is the **owner**.
2. **Migrate** with the owner connection. This creates the tables, the RLS policies and the `NOLOGIN` role `app_user`, and hardens it:

   ```bash
   DATABASE_URL_MIGRATIONS='postgres://neondb_owner:…@ep-….neon.tech/neondb?sslmode=require' pnpm db:migrate
   ```

   Use the owner string from Neon's **Connect** dialog with connection pooling **off** (the host without `-pooler`). The migrate script reads only the shell, not `.env.local`.

3. **Several people only: give `app_user` a login** (Neon SQL editor, as the owner). Use a new password, **not** the owner's: generate one with `openssl rand -hex 24` (hex keeps it URL-safe; otherwise URL-encode `@ : / ? # % &`).

   ```sql
   ALTER ROLE app_user LOGIN PASSWORD '<strong-password>';
   ```

   Running it again replaces the password. Some things to know:

   - The migration created `app_user` with SQL, so Neon's console may not list it under Roles.
   - A connection string copied from Neon's **Connect** dialog for `app_user` has **no password**: add it yourself.
   - Use the **pooled** host for the runtime URL: `postgres://app_user:<password>@ep-…-pooler.….neon.tech/neondb?sslmode=require`.
   - Do not create `app_user` in the Neon console instead: console roles join `neon_superuser`, which the app refuses to run as.

Neon hosts (`*.neon.tech`) automatically use `@neondatabase/serverless` over WebSockets; other hosts use `pg`.

## 2. App (Vercel)

Import the repo and set the project's **Root Directory** to `apps/web` (framework Next.js; pnpm is picked up from the lockfile). Then set the environment variables.

### Environment variables

All of them are validated in `apps/web/lib/server/env.ts`. Mark the secrets as **Sensitive** in Vercel.

| Variable | Required | Secret | Value |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | yes | The pooled URL: the owner's for one owner, `app_user`'s (step 1.3) for several people |
| `DATABASE_URL_MIGRATIONS` | with `SIGN_UP=open` | yes | The owner URL. The Better Auth tables are owner-only; `app_user` has no privileges on them |
| `SIGN_UP` | no | no | `owner` (default in production): the first account owns this Kibako and sign-up closes. `open`: anyone may create an account |
| `BETTER_AUTH_SECRET` | yes | yes | Output of `openssl rand -base64 32` (at least 32 characters; placeholder values are rejected in production) |
| `APP_URL` | off Vercel | no | Your production origin, e.g. `https://brain.example.com`. HTTPS; MCP tokens are bound to `${APP_URL}/api/mcp`. On Vercel it defaults to the project's production domain |
| `BETTER_AUTH_URL` | off Vercel | no | The same origin as `APP_URL` (its default) |
| `CRON_SECRET` | yes on Vercel | yes | Output of `openssl rand -base64 32` (at least 16 characters), Production environment. Vercel Cron sends it to the daily photo clean-up; without it that route refuses every call ([below](#photo-clean-up)) |
| `MEDIA_STORE` | yes on Vercel | no | `r2` ([step 3](#3-photo-storage-cloudflare-r2)) or `vercel-blob` (a connected **private** Blob store; chosen by itself when Vercel's `BLOB_*` variables are present). Without either, photos are written to the function's disk and lost |
| `R2_ACCOUNT_ID`, `R2_BUCKET` | with `r2` | no | From step 3 |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | with `r2` | yes | From step 3 |
| `MEDIA_QUOTA_MB` | no | no | Per-user photo storage, default `200` (about 840 photos) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | no | the secret | Optional GitHub sign-in (both or neither) |
| `LINK_PREVIEWS` | no | no | `off` never fetches recipe links. Default `on`: previews and the photo from a recipe's link (spec 08) |
| `COVERS` | no | no | `off` never looks up covers. Default `on`: after a save, the server asks Open Library (books) or TVmaze (shows) for a matching cover and keeps a link; browsers load the image from them. After turning covers on, or upgrading to a version with them, run `pnpm covers:backfill` once for records saved earlier |

Do **not** set `ALLOW_UNSAFE_DB_ROLE`. With `SIGN_UP=open`, the server refuses tenant queries if `DATABASE_URL`'s role is a superuser, has `BYPASSRLS` or is a member of `neon_superuser`; that variable switches the guard off and exists only for a production build run against `pnpm db:dev`.

## 3. Photo storage (Cloudflare R2)

Photos stay private: the bucket is never public. The app checks the session and the photo's owner on every `/media/<id>` request, then redirects the browser to a presigned URL valid for an hour.

1. **Bucket.** Cloudflare dashboard → R2 Object Storage → **Create bucket**.
   - Name: 3–63 lowercase letters, digits and hyphens, no dots (e.g. `kibako-photos`).
   - Location: Automatic.
   - Jurisdiction: **default**. EU-jurisdiction buckets use a different endpoint that the app does not support.
   - Leave **Public access off** (no `r2.dev` subdomain, no custom domain) and add **no CORS policy**: images load through a redirect, which needs none.
2. **API token.** R2 Object Storage → **Manage API tokens** → **Create API token** (an account token, or a user token):
   - Permissions **Object Read & Write**;
   - **Specify bucket(s)**: only the bucket from step 1;
   - TTL as you like.

   Create it, then copy the **Access Key ID** and **Secret Access Key** (S3 credentials; the secret is shown once). The **Account ID** is on the R2 overview page (32 hex characters).
3. **Vercel** → Project → Settings → Environment Variables (Production, and Preview if previews should keep photos):
   - `MEDIA_STORE` = `r2`
   - `R2_ACCOUNT_ID`, `R2_BUCKET`
   - `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (mark both **Sensitive**)
   - optional `MEDIA_QUOTA_MB` (default `200`)
4. **Redeploy.** The Content Security Policy's `img-src` gets exactly `https://<bucket>.<account>.r2.cloudflarestorage.com` at build time, so a change to `R2_ACCOUNT_ID` or `R2_BUCKET` needs a new deployment. A missing or malformed variable makes the first photo request fail with a message naming it (values are never logged).
5. **Check.** Upload a photo on a recipe's edit page, open the recipe, and confirm the image request redirects (302) to `…r2.cloudflarestorage.com/u/<user>/…/m.webp?X-Amz-…` and loads. Optional: run `pnpm --filter @core/media test` with the four `R2_*` variables exported for a live round trip (put, presigned get, delete).

## 4. Deploy and connect

Deploy, create your account, and connect your assistant to `https://<your-domain>/api/mcp` ([mcp-setup.md](mcp-setup.md)). Settings → "Connect an assistant" shows the exact URL and command for your deployment.

**Each release that adds migrations:** on Vercel, set the build command to `pnpm run vercel-build`, which runs `pnpm db:migrate` (with `DATABASE_URL_MIGRATIONS`, `DATABASE_URL_UNPOOLED` or `DATABASE_URL`) before `next build` on production deploys only (`VERCEL_ENV=production`); preview deploys skip it, so a branch never migrates the production database. Elsewhere, re-run step 1.2 before or with the deploy.

## Photo clean-up

Clean-up deletes uploads never saved into a record (after 24 hours; the photo control discards its own replaced or removed upload at once) and photos kept only for undo (30 days after they were replaced or removed).

- **On Vercel** it is the daily cron in `apps/web/vercel.json` (`GET /api/cron/media-gc`, 04:17 UTC). It runs only with `CRON_SECRET` set; check it under Project → Settings → Cron Jobs. Each run handles up to 200 users within 45 seconds and continues on the next day.
- **Off Vercel**, schedule `pnpm media:gc` daily with the same environment as the app: `DATABASE_URL`, `DATABASE_URL_MIGRATIONS` and the media variables. It reads them from the shell, falling back to `apps/web/.env.local`.

## Preview deployments

Uploads are accepted only from the `APP_URL` / `BETTER_AUTH_URL` origin. On a Vercel preview URL they are refused (403) unless both are set to that preview's URL in the Preview environment (or you use a fixed preview domain). Photos uploaded from a preview are kept only if the Preview environment has the R2 variables too.

## A demo deployment

Don't put a demo account in the production database.

1. Make a Neon branch (e.g. `demo`) from an empty parent.
2. Run steps 1.2 and 1.3 against it.
3. Seed it. Against Neon, `SEED_PASSWORD` (12+ characters) is required, since a public default password would let anyone in:

   ```bash
   DATABASE_URL=<demo app_user url> DATABASE_URL_MIGRATIONS=<demo owner url> SEED_PASSWORD=… pnpm db:seed
   ```

4. Point a separate Vercel project or preview environment at it.

Reset it to a clean state by resetting the branch and seeding again. What the seed creates: [development.md](development.md#demo-data).

## Deleting an account

There is no in-app account deletion yet. `MediaService.purgeUser(userId)` deletes a user's stored photos (objects, then rows) and must run **before** the user row is deleted: the `media` rows would cascade away and orphan the objects. `pnpm db:seed --reset` does this for the demo account. See spec 07 §4.7.

References to "spec NN" point to the design specs (retired; read them with `git show 548e3cf:docs/specs/<file>`).
