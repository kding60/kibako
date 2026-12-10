# 07 — Media: private photo uploads (`@core/domain` media, `@core/media`, `apps/web`)

Status: binding (2026-12-08). ADR-14 in spec 00. Supersedes "Uploads are out of scope" in specs 01 / 04 / 05 and the bundled-photo rules of spec 02's demo-photo changes.

## 1. Decisions (owner-approved, 2026-12-08)

| # | Decision | Why |
|---|---|---|
| D1 | **Storage port in the domain** (`MediaStore`), two adapters: local filesystem (dev + tests, served by an app route) and **Cloudflare R2** via its S3-compatible API. `MEDIA_STORE=local\|r2` (default `local`). | Hexagonal (spec 00 §4.2): the domain decides, adapters store. R2: S3 API, no egress fees, presigned GETs. |
| D2 | **Private.** No public bucket, no public URL. Every read is `GET /media/<id>?size=s\|m\|l` on our origin: authenticate, load the row through `forTenant` (RLS ⇒ another user's id is a **404**, never 403), then redirect to a short-lived presigned R2 URL (or stream the local file). | Photos of a kitchen, a family table, a handwritten recipe card are personal data. |
| D3 | **One copy per user, no cross-user dedup.** Object keys are random (`u/<userId>/<uuid>/<size>.webp`), never content hashes. Same-user reuse of one upload in two records is **not** supported (see §4.3). | Dedup is a side channel (a "this file already exists" timing/quota signal confirms another user holds a photo), weakens tenant isolation (a shared object has two owners and no clean delete), and a content hash in a key fingerprints the photo. |
| D4 | **Only the generated sizes are stored; the original upload is never kept.** Three WebP sizes: **480 / 1200 / 1600 px wide** (never enlarged), quality 78, effort 4, sRGB, auto-rotated, **all metadata stripped**. | See §6 for the measurements. A kept original would hold the EXIF/GPS the browser and server strip, and doubles storage for no rendering benefit. |
| D5 | **Agents cannot upload or set photos.** An MCP write (`upsert_record`, staged or not) whose result **adds, changes or removes** a photo value fails the Validation Gate (`VALIDATION_FAILED`, code `photo_dashboard_managed`). Omitting `photo` keeps it (ADR-7 merge patch). Agent **reverts** may restore an earlier photo (they only ever restore a state the user set; §4.4). | Supersedes spec 01's "nothing more is enforced": an agent-set `src` could now point at a media id, so ownership matters. Rejecting (not silently dropping) lets the agent self-correct. |
| D6 | **Quota is a domain rule** (`QUOTA_EXCEEDED` result), default **200 MB per user** (`MEDIA_QUOTA_MB`). Photos only **held for undo** do **not** count (§5). At the limit only the upload is refused; saving the record without the photo always works. | Owner addition (2026-12-08): best-practice quota UX. |
| D7 | **Pack-agnostic.** A "photo" is any value that parses as `photoValueSchema` and is reached through object keys (not inside a list). The media layer, gate rule, GC and UI never name a pack. Recipes is today's only pack with one. | Future packs reuse it by declaring a `photoValueSchema` field. |
| D8 | **Bundled demo photos are seed input, not served.** The 14 JPEGs move to `packages/db/scripts/seed/photos/`; `pnpm db:seed` uploads them through `MediaService.upload` (same pipeline as the dashboard), so demo recipes reference `/media/<id>`. `apps/web/public/recipe-photos/` and the optimizer's `localPatterns` entry are removed. | The demo shows the real feature. |
| D9 | **Legacy `/recipe-photos/…` values stay valid but inert.** The stored-value schema still accepts the old pattern (so databases seeded before this change keep validating and stay editable), but renderers ignore it (no request, the tint cover shows) and no write may introduce one (§4.2). Refresh a demo account with `pnpm db:seed --reset`. | A version bump + pack migration would fail every pending recipe *update* (merge patches against an older schema are failed on approval, spec 03) for no user benefit. |
| D10 | **New workspace package `@core/media`** (`packages/media`) holds the adapters (local store, R2 store, sharp processor) and the Zod-parsed media config. | Brief said "web: adapters"; but `db:seed` (in `@core/db` scripts) must use the same pipeline and must not import the web app. Dependency direction: domain ← media ← web; db's scripts dev-depend on media. |

Dependencies added (owner-approved): `sharp` 0.35.6, `aws4fetch` 1.0.20 (both in `@core/media` only).

## 2. Threat model

| Threat | Mitigation |
|---|---|
| Reading another user's photo | No public objects. `/media/<id>` requires a session; the row is read through `forTenant` (RLS + app filter); other tenants' ids, malformed ids and unknown ids are the same 404. Presigned URLs are per-object, ≤ 1 h. Keys are random (unguessable) as a second layer. |
| Writing a reference to another user's media into my record | Write path attaches every newly referenced media id with one conditional UPDATE through RLS (`status = 'ready' AND (record_id IS NULL OR record_id = $rec)`); no row → `VALIDATION_FAILED` `unknown_media`. Composite FK `(record_id, user_id) → records(id, user_id)` on `media`. |
| Agent (prompt-injected) sets/changes/removes photos | D5 gate rule. |
| Malicious file (polyglot, SVG/HTML, script) | Magic-byte sniff: only JPEG / PNG / WebP enter the decoder; everything is **re-encoded** to WebP by sharp; we never store or serve the uploaded bytes; responses are `image/webp` + `nosniff`. |
| Decompression bomb | Body ≤ 4 MB; `limitInputPixels` 40 MP (checked from the header before decoding); `sharp.concurrency(1)` per request; min/max edges checked. |
| Metadata leak (GPS, camera serial) | Browser re-encodes via canvas (drops EXIF); server output carries no metadata (sharp default, asserted by a test that writes GPS EXIF into an input). Original not kept (D4). |
| CSRF on the upload / discard routes | `POST /api/media` and `DELETE /api/media/<id>` require `Origin` equal to `APP_URL`'s (or `BETTER_AUTH_URL`'s) origin (route handlers do not get server actions' built-in origin check) and a session cookie (SameSite=Lax). A Vercel **preview URL** is a different origin: uploads there need `APP_URL` set to that preview's URL. |
| Storage abuse / cost (incl. CPU) | Quota (D6), hard ceiling 2× quota including held photos, 30 upload attempts per minute per user (DB-counted, so it holds across serverless instances; rejected images count too), the rate and a full store refused **before** decoding, 4 MB body. |
| GC racing a save or an undo | `attach` and GC's `markCollectable` are single conditional UPDATEs on the row; whichever commits first wins, the other sees the committed row (READ COMMITTED re-check): a save after GC marked a row fails with `unknown_media`, a row attached after GC listed it is not marked, and objects are deleted only for the ids GC actually marked. |
| Cron endpoint abuse | `GET /api/cron/media-gc` requires `Authorization: Bearer ${CRON_SECRET}` (compared in constant time); without `CRON_SECRET` it refuses every call. It only deletes what GC would delete anyway. |
| Secret leakage | R2 keys only in env, parsed once, never logged (config errors name variables only). Presigned URLs are not logged. |
| Broader CSP | `img-src` gains exactly `https://<bucket>.<account>.r2.cloudflarestorage.com` when `MEDIA_STORE=r2`, nothing else. No CORS on the bucket (browsers never call R2 except to GET redirected images, which are not CORS requests). |

## 3. Data model (migration `0005_media.sql`)

```sql
CREATE TABLE media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  record_id uuid,                     -- set on first attach; FK (record_id, user_id) → records(id, user_id), NO ACTION
  status varchar(16) NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading','ready','deleting')),
  key_small text NOT NULL, key_medium text NOT NULL, key_large text NOT NULL,
  content_type varchar(64) NOT NULL,  -- of the stored sizes: image/webp
  bytes bigint NOT NULL CHECK (bytes >= 0),   -- the three stored sizes together (what the quota counts)
  width int NOT NULL, height int NOT NULL,    -- of the large size
  created_at timestamptz NOT NULL,            -- domain clock (rate window, GC)
  attached_at timestamptz,                    -- first time a saved record referenced it
  detached_at timestamptz,                    -- when the record's current data stopped referencing it (null = in use)
  UNIQUE (id, user_id)
);
CREATE INDEX media_user_status_idx ON media(user_id, status, created_at);
CREATE INDEX media_record_idx ON media(record_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON media TO app_user;   -- DELETE: GC and account purge
-- ENABLE + FORCE RLS + tenant_isolation, as every app table (spec 02 C4)
```

Timestamps are passed in by the domain (injected `Clock`), so GC and rate windows are deterministic in tests on both adapters. States of a row:

- **uploading**: row reserved before decoding (`bytes` 0, counted as an attempt), then filled in with the processed sizes (quota reserved) while the objects are written. A crash leaves it for GC.
- **ready, unattached** (`attached_at` null): uploaded, waiting in an unsaved form. Counts towards the quota. GC after **24 h**.
- **ready, in use** (`attached_at` set, `detached_at` null): referenced by its record's current data (active **or archived**: archiving keeps media). Counts.
- **ready, held for undo** (`detached_at` set): replaced or removed; revisions still reference it. Does **not** count. GC **30 days** after `detached_at` (`MEDIA_HOLD_DAYS`).
- **deleting, objectless** (`bytes` 0): a refused upload's released reservation, or a discarded unsaved upload whose objects are already gone. Kept only as an attempt for the per-minute limit; not a GC candidate; GC drops all of a user's objectless rows older than the rate window in one statement at the start of each run (`removeObjectless`).
- **deleting** (with bytes): GC/purge marked it, or an upload failed after its objects may have been written; objects are being deleted; the row goes when they are gone (retried by the next run). Not counted, not servable, not attachable; still counted as an attempt by the rate limit while it is under a minute old.

## 4. Flows

### 4.1 Upload (`POST /api/media`, body = image bytes)

1. **Browser** (photo control, `apps/web/lib/media/client.ts`): `createImageBitmap` (EXIF orientation applied) → canvas filled white (JPEG has no alpha: transparent PNG areas would turn black) → JPEG, long edge ≤ 2400 px, quality 0.88, then 0.78 and 0.66 if still > 4 MiB. This strips EXIF and keeps every request under Vercel's 4.5 MB function body limit. Files the browser cannot decode (e.g. HEIC outside Safari) get "That file isn't a photo this browser can read. Choose a JPEG, PNG or WebP photo." and are never sent. Upload by `XMLHttpRequest` for progress; the answer is Zod-parsed.
2. **Route** (thin, `apps/web/lib/server/media-routes.ts`): session → 401; `Origin` must equal the origin of `APP_URL` or `BETTER_AUTH_URL` → else 403; `Content-Length` > 4 MB → 413 before reading; read the body with a 4 MB cap; call `MediaService.upload(userId, bytes)`; map the `Result` to JSON. Route handlers have no body-size config in Next; the cap is enforced in code (`MAX_UPLOAD_BYTES` = 4 MiB). Server actions keep Next's default 1 MB (no file goes through them).
3. **`MediaService.upload`** (domain):
   1. size ≤ 4 MiB, else `MEDIA_REJECTED/too_large`;
   2. magic bytes: JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF????WEBP`; else `unsupported_type` (HEIC/AVIF/GIF/SVG are rejected: the browser converts HEIC; prebuilt sharp has no HEIC decoder);
   3. **pre-check, transaction 1** (before any decoding): `media.lockForUpload()` (per-tenant advisory lock), rate limit (`countCreatedSince(now − 60 s)` ≥ 30 → `RATE_LIMITED`; every row counts, including released reservations, so rejected images count as attempts), a full store (`used + 1 byte > quota`, or `used + held + 1 > 2 × quota`) → `QUOTA_EXCEEDED` (`incomingBytes` 0); then **reserve**: insert the row `uploading` with `bytes` 0;
   4. `ImageProcessor.process` (port; adapter = sharp) with the sniffed type: header-only probe → the decoder's format must equal the sniffed one, else `undecodable`; `too_many_pixels` (> 40 MP) / `too_small` (an edge < 200 px); then rotate, sRGB, three WebP sizes, no metadata. A rejection (or a throw) **releases** the reservation (status `deleting`, 0 bytes: not counted, removed by GC, still an attempt this minute);
   5. **binding check, transaction 2**: lock again, quota with the real size (§5) → `QUOTA_EXCEEDED` (releases the reservation), else `recordProcessed` (bytes, size, content type);
   6. `MediaStore.put` × 3 (outside the transaction); on failure: best-effort delete of the keys, release the reservation, rethrow (infra error);
   7. transaction 3: `markReady` (only from `uploading`). Returns `{ id, src: "/media/<id>", width, height, bytes, usage }`.

### 4.2 Attaching through the normal write path

A photo value is `{ src: "/media/<uuid>", alt, credit? }` in record data. Every state change of a record's data goes through `createRecord` / `replaceData` (spec 03 `writes.ts`), which now call `syncMediaRefs(repos, recordId, previous, next, at)` in the same transaction:

- **added** media ids: `attach` is one conditional UPDATE: only a row of this tenant that is `ready` and unattached or attached to this same record (`WHERE status = 'ready' AND (record_id IS NULL OR record_id = $rec)`); it sets `record_id`, `attached_at` if unset and clears `detached_at`. No row updated → `VALIDATION_FAILED` at the photo's `/…/src` pointer (`unknown_media`, "This photo is no longer available. Upload it again."); the transaction rolls back. Because the condition is evaluated on the committed row, it also closes a concurrent GC marking the row `deleting` and two saves attaching one upload to two records.
- **removed** ids: `detach` (sets `detached_at`).
- A newly introduced **legacy** `/recipe-photos/` value: `VALIDATION_FAILED` (`legacy_photo`). Keeping an existing one is fine.

Agent rule (D5) runs in `RecordService.create/update` before staging: `photoChanges(previous, next)` non-empty for a non-user actor → `VALIDATION_FAILED` `photo_dashboard_managed`, hint "Leave photo out of the write; only the user can add, change or remove photos, in the dashboard."

### 4.3 Removing and replacing

The control only edits the record's data: remove = the field becomes absent (merge patch `null`), replace = a new upload's `src`. The old media is detached (held for undo), never deleted by the write. One upload belongs to one record; using it in another record is `unknown_media` (simpler bookkeeping, no shared ownership).

### 4.4 Undo / history

Revert restores an earlier data state through `replaceData`, so a held photo is re-attached (counts again; undo is never blocked by the quota). If the earlier state references media that GC already deleted (older than the hold), the revert drops that photo value before validation (the record comes back without it; the revert's diff shows it removed). History and the Inbox describe photos in words (unchanged).

### 4.5 Serving (`GET /media/<id>?size=s|m|l`, default `m`)

Session → else 401. `MediaService.open(userId, id, size)` → `NOT_FOUND` (unknown, malformed, other tenant, not `ready`) → 404 `Cache-Control: no-store`.
- **R2:** 302 to a presigned GET (SigV4, region `auto`, virtual-hosted `https://<bucket>.<account>.r2.cloudflarestorage.com/<key>`, `X-Amz-Expires` 3600). The signing time is rounded down to 30-minute buckets, so repeat requests in a window redirect to the **same URL** and the browser reuses its cached image; the redirect carries `Cache-Control: private, max-age=<seconds the URL stays valid − 60>` (≥ 29 min). Objects are written with `Cache-Control: private, max-age=31536000, immutable` (keys never change content).
- **Local:** 200 with the bytes, `Content-Type: image/webp`, `Cache-Control: private, max-age=3600`.

**Rendering:** plain `<img>` with our own `srcset` (`?size=s 480w, ?size=m 1200w, ?size=l 1600w`) and per-variant `sizes` that follow the real layout (spec 05, 2026-12-08: the 4-column recipe grid), not `next/image`: the sizes are pre-generated, the optimizer would fetch the private image server-side without the user's session (it cannot), and it would re-encode a third copy. `CoverBand` keeps its fixed 3:2 box, so there is no layout shift; widths in `srcset` are nominal (a smaller original yields smaller files, which the box scales). The `images` config allows no local or remote pattern (the optimizer is unused).

### 4.6 GC (`MediaService.collectGarbage(userId)`, the daily cron, `pnpm media:gc`)

Candidates: `deleting` rows that still have bytes (objectless ones are dropped in bulk, see §3); unattached rows (`uploading`/`ready`) older than 24 h; held rows with `detached_at` older than 30 days (strictly: at exactly 30 days a photo is still held). Before deleting a held row the service re-reads its record: if the current data references it, it is re-attached instead (self-healing). Then `markCollectable(ids, cutoffs)` (tx): one UPDATE that **re-states the candidate predicate** in its WHERE and returns the ids it marked `deleting`; a row attached or re-attached (save, undo) since it was listed is left alone. → `MediaStore.delete` each key (idempotent) **only for the marked ids** → delete those rows (tx).

**Scheduling.** `apps/web/vercel.json` runs `GET /api/cron/media-gc` daily (04:17 UTC). The route requires `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron sends it when `CRON_SECRET` is set; unset → every call is refused), lists user ids on the owner connection (`listUserIds`) and runs `collectGarbage(userId, { batch: 100, deadline })` per user, bounded per run (200 users, 45 s; `maxDuration` 60 s). The deadline is checked before every row's object deletes, not only between users: rows already marked stay `deleting` (`deferred`) and the next run finishes them; with more users, each day starts at a different offset so every user gets a turn. One user's failure is logged and the run continues. `pnpm media:gc` (`packages/db/scripts/media-gc.ts`) does the same for all users from a shell.

**Unsaved uploads.** The photo control remembers the upload it made in this form; when it replaces or removes that upload before Save, it calls `DELETE /api/media/<id>` (owner only, same `Origin` check as the upload, best effort, failures ignored): `MediaService.discardUnsaved` marks the row with the same conditional UPDATE (only `attached_at IS NULL`, so a save that attached it first wins), deletes its objects and keeps the row **objectless** (`deleting`, 0 bytes): it no longer counts towards the quota but still counts as an attempt, so upload + discard cannot get round the per-minute limit (the 31st attempt in a minute is `RATE_LIMITED`). Settings → Storage shows the rest: "N uploads not saved to a recipe (X MB), freed within a day".

### 4.7 Account deletion

There is no account-deletion feature yet (gap, unchanged). `MediaService.purgeUser(userId)` deletes all of a user's objects and rows; `pnpm db:seed --reset` calls it before deleting the demo account (rows would cascade, objects would not). Any future account deletion must call it first.

## 5. Quota

- **Counted ("used")**: `bytes` of rows not held for undo and not `deleting` (in use, unattached, uploading).
- **Held for undo**: shown separately in Settings with the date the next one is freed (`detached_at + 30 d`).
- Upload is refused when `used + incoming > quota`, or when `used + held + incoming > 2 × quota` (hard ceiling against upload/remove churn; the copy then names the release date).
- Levels for the UI: `ok` < 80 % ≤ `warn` < 95 % ≤ `critical` < 100 % ≤ `full`. `warn` shows a quiet muted line, `critical` an amber notice (it waits on the user), on the photo control and in Settings; `full` refuses the upload with: "Your photo storage is full (200 MB). Remove photos you no longer need in Settings → Storage." Typed form data is never lost; the record saves without the photo.
- Settings → Storage: meter ("86 MB of 200 MB used"; within 10 % of the limit both sides get one decimal, the used side rounded down, so it never reads "17 MB of 17 MB"), "about N more photos" (from the measured average, §6; omitted when N is 0), held-for-undo line, unsaved-uploads line (§4.6), the 10 largest photos in use with a link to their record and **Remove** (a dashboard edit removing the photo from that record: a revision, so undoable; the photo becomes held, so the space frees from the quota at once). A photo on an **archived** record has no Remove; its size line says "205 KB, archived recipe. Restore it to remove the photo.": archived records are not edited (`MediaService.removeFromRecord` returns `INVALID_STATE` with that plain copy). Refusals never show internal ids.
- The refusal alert on the photo control links "Settings → Storage".

## 6. Sizes: measured (2026-12-08, the 14 demo photos, 2000 × 1333 JPEG, sharp 0.35.6, one thread, M-series laptop)

Largest rendered box: the recipe page photo stacked below `md` (≤ 703 CSS px at 767 wide → 1406 device px at 2x) and the card (≤ 368 CSS px → 736 at 2x); the `md+` spread is ≤ 593 CSS px (1186 at 2x). So **480** (1x cards, small phones), **1200** (2x cards, the spread at 2x, 3x phones), **1600** (2x tablets below `md`). 2000 is never needed.

| Encoding (480 / 1200 / 1600) | avg KB per photo (s / m / l) | encode ms per photo |
|---|---|---|
| WebP q75 | 214 (19 / 76 / 119) | 224 |
| **WebP q78 effort 4 (chosen)** | **244 (21 / 87 / 136)** | **230** |
| WebP q80 | 269 (23 / 96 / 150) | 236 |
| AVIF q50 effort 4 | 146 (12 / 51 / 83) | 4386 |
| AVIF q55 effort 2 | 199 (15 / 70 / 114) | 565 |

AVIF at a usable speed (effort 2) saves ~7 % over WebP; at effort 4 it saves 40 % but takes ~4.4 s per photo on one core (Vercel functions have 1–2 vCPU; a slow upload is worse UX than 100 KB). WebP decodes faster on low-end phones. **Average stored per photo: ~244 KB** (`MEDIA_AVERAGE_PHOTO_BYTES`), so 200 MB ≈ 840 photos. Phone photos have more detail than these 2000 px crops; real uploads may be somewhat larger.

## 7. Configuration (`@core/media` `parseMediaConfig`, read via `apps/web/lib/server/env.ts` and the scripts)

| Variable | Default | |
|---|---|---|
| `MEDIA_STORE` | `local` | `local` \| `r2` |
| `MEDIA_LOCAL_DIR` | `<repo>/.data/media` | local adapter root (gitignored via `.data`); a relative value is resolved against the **repo root**, never the process cwd (which differs between `next dev`, scripts and tests) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | — | all required when `MEDIA_STORE=r2`; startup fails naming the missing ones (values never printed) |
| `MEDIA_QUOTA_MB` | 200 | per user |
| `CRON_SECRET` | — | bearer secret for `/api/cron/media-gc` (≥ 16 characters); unset → the route refuses every call (GC then only runs via `pnpm media:gc`) |

**R2 jurisdiction.** Only buckets in the **default jurisdiction** are supported: EU-jurisdiction buckets use a different endpoint (`<account>.eu.r2.cloudflarestorage.com`) that the adapter and the CSP host do not build.

**Vercel previews.** Uploads and discards check `Origin` against `APP_URL` / `BETTER_AUTH_URL`. A preview deployment's URL is a different origin, so uploads there are refused (403) unless `APP_URL` (and `BETTER_AUTH_URL`) are set to that preview's URL for the Preview environment.

`MEDIA_STORE=local` in production is allowed only for previews (it writes to the server's disk, which is ephemeral on Vercel); the env parser warns once.

## 8. Testing (required)

- **Domain** (`packages/domain/test/media/*`, InMemory UoW + fake store/processor): magic bytes; size cap; quota (used vs held, 2× ceiling, levels); rate limit, rejected images counted, full store refused before decoding; upload failure compensation; discarding an unsaved upload; one upload in two records; GC racing a save; attach/detach via record writes; ownership (unknown / other tenant / other record → `unknown_media`); agent create/update with photo → `photo_dashboard_managed` (auto and staged); agent update without photo keeps it; legacy values inert; revert re-attaches and drops GC'd media; GC rules (24 h, 30 d, self-heal, `deleting` retry); purge; open → redirect/bytes/404.
- **DB**: `media` in the repo contract suite (both adapters; conditional `attach`, `markCollectable` re-checking the predicate); on PGlite: a save while GC runs and an undo at the 30-day boundary, both orders; RLS isolation (read/update/delete/insert across tenants; other tenant's id → not found); composite FK; catalog grants (`media: DELETE, INSERT, SELECT, UPDATE`); service integration on PGlite.
- **`@core/media`**: sharp processor (fake PNG with wrong magic bytes rejected by the service; decompression bomb; EXIF/GPS stripped; three sizes, WebP, ≤ requested width; rotation); local store (path traversal refused); R2 store with a mocked `fetch` (PUT signed with SigV4 `auto`/`s3`, virtual-hosted URL, key encoding, presigned GET query, stable URL within a window, DELETE 404 tolerated); config parsing (missing R2 vars named, secrets not echoed). Optional live R2 test only when `R2_*` env vars are set.
- **Web**: `/api/media` (401, origin 403, 413, error mapping), `DELETE /api/media/[id]` (401, origin 403, 404 for saved / foreign, 204), `/api/cron/media-gc` (bearer secret, bounded rotation, one failure doesn't stop the run) and `/media/[id]` (401, 404 for another user, redirect/stream, cache headers); CSP host; photo control (states, a11y labels, quota notice, discarding its own unsaved upload, the Storage link); a missing object falls back on mount (cover, control preview, Settings thumbnail) and hides the credit; covers render `srcset`.
- **E2E**: upload in the edit page → card + detail show it → replace → undo restores the previous photo → remove; a second user gets 404 for the first user's `/media/<id>`.

## 9. Unverified until real R2 credentials exist

Live signature acceptance by R2 (PUT, presigned GET, DELETE), R2 returning the stored `Cache-Control`, virtual-hosted TLS for the chosen bucket name, and latency of the redirect hop. The adapter is built against Cloudflare's documented S3 API (endpoint `https://<account>.r2.cloudflarestorage.com`, virtual-hosted `<bucket>.<account>…`, region `auto`, presigned GET/PUT/HEAD/DELETE, max 7 days) and unit-tested against a mocked `fetch`; `pnpm --filter @core/media test` runs a live round trip when the `R2_*` variables are set.

## Deviations / implementation notes

- **Held photos are freed after 30 days (changed decision).** The first brief said media referenced by any revision must never be deleted; the owner's quota addition says photos held for undo don't count and Settings must say when they are freed. Keeping every revision's photo forever would make "freed" untrue and storage unbounded under upload/replace churn, so held photos are deleted 30 days after they were replaced or removed (`holdDays`), and a revert to an older state whose photo is gone restores the record without that photo (`dropMissingMedia`; §4.4). The 2× hard ceiling bounds what can be held meanwhile.
- **Legacy `/recipe-photos/` values are valid but inert** (D9) instead of migrated: no pack version bump, so pending recipe updates keep applying.
- **`@core/media` package** (D10) instead of adapters in the web app, so `db:seed` and `media:gc` share the exact pipeline.
- **WebP over AVIF** (§6): AVIF saves 7 % at a usable encode speed, 40 % only at ~4.4 s per photo.
- **Browser re-encode quality steps** are 0.88 / 0.78 / 0.66 at 2400 px instead of "q0.9, then 2000 px at q0.8": a 2400 px photo at q0.88 is normally well under 4 MiB, and lowering quality before resolution keeps the detail the 1600 px size needs.
- **CSP in `next.config.ts`** reads `MEDIA_STORE` / `R2_ACCOUNT_ID` / `R2_BUCKET` from `process.env` itself (duplicating `r2Origin`'s two regexes, with a test that the hosts match): the config is loaded outside the server bundle and must not import sharp. It also allows `blob:` for the control's local preview of the file being sent.
- **Route handlers are factories** (`createUploadHandler`, `createServeHandler`) with the session and service injected, so their status codes and headers are unit-tested without a server.
- **Not added:** in-app account deletion (gap documented in §4.7 and `docs/deploying.md`, "Deleting an account").
- **Review fixes (2026-12-08):** rate/quota pre-check and reservation before decoding, rejected attempts counted (§4.1); conditional `attach` and `markCollectable` against the GC/attach race (§4.2, §4.6); the daily cron route (§4.6); discarding unsaved uploads (§4.6); no Remove on archived records (§5). The 30-day hold deviation above stands on these.
- **Optional, not done:** when a revert drops a photo GC already deleted, the History/Undo UI does not yet say so (the revert's diff shows the photo removed).

## Change (2026-12-08): photos from a recipe's link (spec 08)

A second, server-side source of uploads: `LinkPreviewService` downloads the image a record's source page declares (SSRF-hardened fetcher, image cap = `MAX_UPLOAD_BYTES`, `image/*` only) and calls `MediaService.upload(userId, bytes)` exactly like the dashboard: same magic-byte check, re-encode, metadata strip, three sizes, quota (pre-checked before downloading; `QUOTA_EXCEEDED` → skipped quietly, `photo_state = quota_full`, explained on the record page) and rate limit. The photo is written with the normal update path, so `syncMediaRefs` attaches it and GC, undo holds and Storage → Remove apply unchanged; if the write cannot happen (a photo appeared, the link changed) the upload is discarded at once with `discardUnsaved`. **Policy (D5 restated):** agents still cannot upload or set photos; this write is attributed to `actor = "system"` (`link-preview`), never to the agent. It never replaces a photo and never re-adds one the user removed. `link_previews.image_media_id` → `media` is `ON DELETE SET NULL`, so GC never breaks a preview. No CSP change: thumbnails are `/media/<id>?size=s`.

## Change (2026-12-08): public demo (spec 09)

A read-only principal gets a media service whose only methods are the reads (`open`, `usage`, `storage`, `usageOf`); `upload`, `discardUnsaved`, `removeFromRecord` and `collectGarbage` answer `READ_ONLY_DEMO`. `POST /api/media` refuses a demo session with `403 READ_ONLY_DEMO` before reading the body; `DELETE /api/media/<id>` answers 403. The daily `/api/cron/media-gc` (system principal) also deletes expired demo sessions and reports `demoSessionsDeleted`.
