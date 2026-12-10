# 08 — Link previews and the photo from a recipe's link (`@core/domain` link-preview, `@core/media` link-fetch, `apps/web`)

Status: binding (2026-12-08). ADR-15 in spec 00. Builds on spec 07 (media): the auto photo goes through `MediaService.upload`, `syncMediaRefs`, the quota and GC unchanged.

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| L1 | **A pack declares its source link** (`PackDefinition.sourceLink = { field, photoField? }`, top-level keys). Recipes: `{ field: "source_url", photoField: "photo" }`. Nothing in the service, table or UI names a pack. Lint: `field` is a top-level key, `photoField` a top-level key whose schema has the photo shape. | Pack-agnostic like media (spec 07 D7). |
| L2 | **The page never fetches.** A preview is fetched (a) in the background **after** a write that leaves a record with a link that has no preview yet (create, the link changed, a revert back to an old link after its row was pruned), and (b) when the user presses **Refresh preview**. The detail page only reads the stored row. | A slow or hostile site must not slow a page, a save or an MCP call. |
| L3 | **Post-commit hook in the domain.** `ServiceDeps.onRecordWritten(userId, recordId)` fires once per record whose row was inserted or updated, only after the tenant transaction committed (a `UnitOfWork` decorator in `createServices`), for every service path (dashboard, MCP, approvals, reverts, Settings → Storage "Remove"). The web composition root schedules `LinkPreviewService.syncAfterWrite` with `after()` from `next/server`. Listener errors are swallowed and logged; a write never fails because of it. | One place, no path forgotten; the save's response is sent before any network I/O. |
| L4 | **Per user, per record and URL.** Table `link_previews`, unique `(user_id, record_id, url)`, RLS like every app table, composite FKs with `user_id`. No sharing or dedup across users, the same privacy rule as photos (spec 07 D3): one user's fetch never reveals that another user saved the same link. | |
| L5 | **Preview text is untrusted plain text.** Decoded, tag-stripped, control and bidi-override characters removed, whitespace collapsed, capped (title 300, site name 100, description 500 characters, all URLs 2048), stored as text and rendered as React text only. Image URLs are never rendered: they are only fetched by the server. | |
| L6 | **The photo from the link is a system action.** If the record has no photo, the page declares one (`og:image`, then JSON-LD `Recipe.image`, then `twitter:image`), the user has not declined it, and the quota has room, the server downloads it (image caps, `image/*`), passes the bytes to `MediaService.upload` (magic bytes, re-encode, metadata strip, three sizes, quota, rate limit) and writes it as the photo with a revision attributed to **`actor = "system"`, `actor_detail = "link-preview"`**. Agents still can never send photo bytes or a photo id (spec 07 D5 unchanged): what the server derives from the record's own link is not the agent's write. | The agent chose the link (with the user's say-so, via capture mode); the server chooses the photo, under the same rules as an upload. |
| L7 | **Never replace a photo; remember a decline.** The photo is only set when the record has none at that moment (re-checked under the record lock just before writing). If the user removes or replaces an auto photo (edit, undo, Storage → Remove), the next sync marks the preview's photo **declined** for that record and URL; later saves and refreshes never add it again. A new link is a new row (a new page, a new decision). | |
| L8 | **Quota full is quiet.** Before downloading, the service checks the quota; when full (or the upload says `QUOTA_EXCEEDED`), the photo is skipped, `photo_state = "quota_full"` is stored, the save is unaffected and the card says "Its photo wasn't added: your photo storage is full." with a link to Settings → Storage. | Spec 07 D6: the save always works. |
| L9 | **SSRF-hardened fetcher, an adapter behind a port** (`LinkFetcher`, `@core/media/src/link-fetch/`). See §4. | Agents (possibly prompt-injected) choose the URL. |
| L10 | **HTML parser: `parse5` 8.1.1** (adapter only, `@core/media`). The WHATWG-conformant parser jsdom uses (already in the lockfile through jsdom; one dependency, `entities`); it parses hostile markup the way a browser does (unclosed tags, `<script>` raw text, comments), decodes entities in text and attributes, and never executes anything. The adapter only extracts `<title>`, `<meta>`, `<base href>` and `application/ld+json` script text into a plain `RawPageMeta`; every rule (precedence, JSON-LD walking, cleaning, URL resolution) is pure domain code (`@core/domain` `link-preview/`). | A hand-written tokenizer would get raw-text elements and attribute quoting wrong in ways that matter for hostile input. `htmlparser2` 12 needs four packages and is not spec-conformant. |
| L11 | **YouTube is out of scope.** `youtube.com`, `*.youtube.com`, `youtube-nocookie.com`, `youtu.be` links are plain links: no fetch, no row, no Refresh control. Links on a port other than 80/443 are treated the same way. | Brief. |
| L12 | **Thumbnail = the stored photo from the link, not shown on the record page.** The view carries `thumbnailMediaId` when the preview's image was stored (it is the recipe's photo from the link and still ready), but the record page's card shows no thumbnail (review 2026-12-08: it repeated the big photo just above and squeezed the title); the data stays for other surfaces. An image is downloaded only to become the photo; for a recipe that already has the user's own photo no second copy is stored (it would spend the user's quota on a picture the page already shows). | Quota; one copy per purpose. |
| L13 | **No remote images at runtime.** The CSP's `img-src` is unchanged; a thumbnail is `/media/<id>?size=s`, served like any upload. | Spec 06. |

## 2. Data model (migration `0006_link_previews.sql`)

```sql
CREATE TABLE link_previews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  record_id uuid NOT NULL,          -- FK (record_id, user_id) → records(id, user_id), NO ACTION
  url varchar(2048) NOT NULL,       -- the normalised link (credentials and fragment removed)
  status varchar(16) NOT NULL CHECK (status IN ('pending','ready','failed')),
  failure varchar(32),              -- why it failed (codes §4); on a kept 'ready' row, the last failed attempt
  title varchar(300), site_name varchar(100), description varchar(500),
  final_url varchar(2048),          -- after redirects (shown as the domain when no site name)
  image_url varchar(2048),          -- the page's declared image (never rendered)
  photo_state varchar(16) NOT NULL DEFAULT 'none'
    CHECK (photo_state IN ('none','applied','declined','had_photo','no_image','quota_full','failed')),
  image_media_id uuid,              -- FK (image_media_id, user_id) → media(id, user_id) ON DELETE SET NULL (image_media_id)
  attempted_at timestamptz NOT NULL,-- last fetch attempt (domain clock): rate limit, cooldown, staleness
  fetched_at timestamptz,           -- last completed fetch; a failed attempt that keeps a preview leaves it
  created_at timestamptz NOT NULL,
  UNIQUE (id, user_id), UNIQUE (user_id, record_id, url)
);
CREATE INDEX link_previews_user_attempted_idx ON link_previews(user_id, attempted_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON link_previews TO app_user;   -- DELETE: pruning old links
-- ENABLE + FORCE RLS + tenant_isolation (spec 02 C4)
ALTER TABLE record_revisions: actor CHECK becomes ('agent','user','system')

CREATE TABLE link_fetch_attempts (    -- one row per page fetch started (the per-user rate limit)
  id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL
);
CREATE INDEX link_fetch_attempts_user_attempted_idx ON link_fetch_attempts(user_id, attempted_at);
GRANT SELECT, INSERT, DELETE ON link_fetch_attempts TO app_user;   -- append and prune (rows > 1 h)
-- ENABLE + FORCE RLS + tenant_isolation
```

- Rows for a record's **other** URLs are kept for 30 days after their last attempt (so an undo of a link change shows the old preview again without a fetch, and so attempts stay countable for the rate limit), then pruned by the next sync of that record.
- `image_media_id` is a composite FK to `media` with `ON DELETE SET NULL (image_media_id)` (PostgreSQL 15+ column list), so GC deleting a held photo never breaks a preview row.
- States: `pending` = a fetch claimed the row at `attempted_at` (another sync leaves it alone for 60 s; after that the page treats it as failed and the next save or a refresh retries); `ready` = metadata stored (any field may be null: a page with no metadata is `ready` and renders the plain link; `failure` set on a `ready` row records the last failed attempt of a kept preview, cleared by the next success); `failed` = the fetch failed (`failure` says why; it is not retried by a save, only by a link change or Refresh preview).

## 3. Flows

### 3.1 `LinkPreviewService.syncAfterWrite(userId, recordId)` (background, never throws)

1. **Transaction 1:** read the record. No pack `sourceLink`, archived, or no valid link → nothing (rows of other URLs are pruned as above). Link not previewable (L11) → nothing.
2. Existing row for the link:
   - `photo_state = applied` and the record's data no longer references `image_media_id` → `declined` (L7). Done.
   - `pending` younger than 60 s, `ready`, or `failed` → nothing (a save without a link change never fetches). Only a stale `pending` is claimed again.
3. **Lock, look again, rate limit:** take the per-user advisory lock, then re-read the row: if another sync or refresh claimed this link while this one waited, stop (a refresh answers `RATE_LIMITED` with the cooldown), so one page is never fetched twice at once. Then count this user's entries in `link_fetch_attempts` from the last minute (one per page fetch started, refreshes included; re-claiming a row or pruning old links never hides one): ≥ 20 → nothing is written (the next save of the record tries again; Refresh answers `RATE_LIMITED`). Otherwise log the attempt (entries older than an hour are deleted) and **claim**: upsert the row `pending` with `attempted_at = now`. Image downloads are not logged: at most one per page fetch. **There is no global cap** across users: each user is limited, the deployment as a whole is not (a platform-level egress limit is the place for that).
4. **Fetch** (no transaction open): `LinkFetcher.fetchPage(url)` → failure → row `failed` with the code and `fetched_at = now`; when the row already held a preview (`ready`), it stays `ready` with its text **and its old `fetched_at`**, and `failure` records the code (the card must not look freshly refreshed; Refresh reports `lastAttemptFailed`). Success → `HtmlMetaReader.read(html)` → `extractPreview(raw, finalUrl)` (§5).
5. **Transaction 2:** store the metadata (`ready`), then decide the photo with the record re-read: it has a photo → `had_photo`; the row is `declined` → unchanged; no image declared → `no_image`; quota full → `quota_full`; else candidate.
6. Candidate: `fetchImage(imageUrl)` (failure → `failed`), then `MediaService.upload(userId, bytes)` (`QUOTA_EXCEEDED` → `quota_full`; any other refusal → `failed`).
7. **Transaction 3:** lock the record; it must still be active, hold the same link, have no photo, and the row must not be `declined` and still be this attempt; then `prepareUpdate(pack, record, { [photoField]: photo })` and `replaceData(…, { actor: "system", actorDetail: "link-preview" })` (`syncMediaRefs` attaches the upload as for any write); row `applied`, `image_media_id` set. Any check failing → the upload is discarded at once (`MediaService.discardUnsaved`) and the row says `had_photo`.

The photo value: `{ src: "/media/<id>", alt: <record title>, credit: { author: <site name or domain, ≤ 200 characters>, source_url: <the page> }, origin: "source_link" }` (`license` is optional in a credit since 2026-12-08; spec 01). The recipe page's caption reads **"Photo from <site>"**, linked to the page.

### 3.2 `refresh(userId, actor, recordId)` (the Refresh preview button)

User only (`FORBIDDEN` otherwise). The record must be active with a previewable link (`INVALID_STATE` with plain copy otherwise). Cooldown: a row attempted in the last 30 s → `RATE_LIMITED` (`retryAfterSeconds`); the per-user limit applies too. Then steps 3–7 with the metadata re-fetched even when a row exists. Runs inside the server action (the user is waiting for it; at most two 5 s fetches plus the encode), and returns the new view. The photo rules are the same: a refresh never replaces a photo and never re-adds a declined one; it adds the page's photo only when the record has none and the row is not `declined`.

### 3.3 `get(userId, recordId)` (the page)

Reads the row for the record's current link in one transaction. Returns `{ url, host, status ("ready" | "pending" | "failed" | "none"), title, siteName, description, thumbnail (media id, only when `applied` and the media row is ready), photoNote ("quota_full" | null), fetchedAt, refreshable }`. A `pending` row older than 60 s is reported as `failed`. No row → `none`.

## 4. The fetcher (`@core/media` `link-fetch/`)

`createSafeLinkFetcher(options)` implements the domain port `LinkFetcher { fetchPage(url), fetchImage(url) }`; expected failures are values `{ ok: false, failure: { code } }`, never exceptions, and never contain an address, a host's IP or a system error message.

| Rule | Implementation |
|---|---|
| Schemes / ports | `http:` and `https:` only; port 80 or 443 (explicit or default) on every hop; else `invalid_url`. URL credentials are removed before the first request; a fragment is dropped. |
| DNS | c-ares (`dns.promises.Resolver`): `resolve4` and `resolve6` in parallel, 1.5 s per try, 2 tries, cancelled when the 5 s deadline fires; once one family has answers the other gets 300 ms, then is cancelled (a nameserver that drops AAAA must not hold the fetch for 5 s); not `dns.lookup`, which runs on the libuv threadpool where a hanging nameserver would starve scrypt (sign-in), zlib and fs (review 2026-12-08). `localhost` / `*.localhost` are `blocked` before any lookup (c-ares does not read /etc/hosts). **Every** returned address must be public (`classifyAddress`): a host that resolves to any blocked address is `blocked`. IP-literal hosts are checked the same way (the WHATWG parser has already normalised `0x7f.1`, `2130706433` and friends). |
| Blocked (IPv4) | `0.0.0.0/8`, `10/8`, `100.64/10` (CGNAT), `127/8`, `169.254/16` (link-local, incl. the metadata address `169.254.169.254`), `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.88.99/24`, `192.168/16`, `198.18/15`, `198.51.100/24`, `203.0.113/24`, `224/4` (multicast), `240/4` incl. `255.255.255.255`. |
| Blocked (IPv6) | `::` and `::1`; `::ffff:0:0/96` (IPv4-mapped: the embedded IPv4 is checked), `::/96` (IPv4-compatible: embedded checked), `64:ff9b::/96` (NAT64: embedded checked), `64:ff9b:1::/48`, `2002::/16` (6to4: embedded checked), `2001::/32` (Teredo), `2001:db8::/32`, `100::/64`, `fc00::/7` (ULA, incl. `fd00:ec2::254`), `fe80::/10`, `fec0::/10`, `ff00::/8`. Anything not global unicast (`2000::/3`) is blocked. |
| Pinning | The request connects to the vetted address: `http(s).request` with a custom `lookup` that returns only that address (no second resolution, so no TOCTOU / DNS rebinding); TLS SNI and certificate checks still use the host name; `agent: false` (no pooled socket to another address). |
| Redirects | Manual, at most 3; each `Location` is resolved against the current URL and goes through every rule again (scheme, port, credentials, DNS, block list, pinning). 4th → `too_many_redirects`. |
| Limits | One deadline of **5 s** per `fetchPage` / `fetchImage` call (DNS, connect, headers, every hop and the body); `timeout`. Body caps: **1 MiB** for HTML, **4 MiB** (`MAX_UPLOAD_BYTES`) for images, enforced on `Content-Length` and while streaming, after decompression (`gzip`, `deflate`, `br`; other encodings `unreadable`); `too_large`. |
| Types | Pages: `text/html` or `application/xhtml+xml`; images: `image/*` (and then the media pipeline's magic bytes); else `wrong_type`. Non-2xx → `http_status`. |
| Headers | `User-Agent: Mozilla/5.0 (compatible; RecipeBoxLinkPreview/1.0)`, `Accept`, `Accept-Encoding`, `Accept-Language: en`; no cookies, no `Authorization`, no `Referer`, nothing about the user. |
| Charset | `Content-Type` charset, else `<meta charset>` in the first 1024 bytes, else UTF-8 (`TextDecoder`, unknown labels → UTF-8). |
| Switch | `LINK_PREVIEWS=off` replaces the fetcher with one that always answers `disabled` (no network at all). |

Failure codes (stored in `failure`): `invalid_url`, `blocked`, `dns`, `timeout`, `too_large`, `wrong_type`, `http_status`, `too_many_redirects`, `network`, `unreadable`, `disabled`.

## 5. Extracting the preview (pure, `@core/domain` `link-preview/`)

`extractPreview(raw: RawPageMeta, pageUrl)`:

- **title**: `og:title` → `twitter:title` → JSON-LD `Recipe.name` → `<title>`.
- **site name**: `og:site_name` → `application-name` → JSON-LD publisher name → null (the card then shows the domain, without `www.`).
- **description**: `og:description` → `twitter:description` → `description` → JSON-LD `Recipe.description`.
- **image**: `og:image:secure_url` / `og:image` / `og:image:url` → JSON-LD `Recipe.image` (string, list, or `ImageObject.url`/`contentUrl`; the first usable) → `twitter:image` / `twitter:image:src`. Open Graph comes first (changed during the live check, 2026-12-08): it is the page's share image, while JSON-LD lists often start with a small crop (one live page gave a 440 × 400 resize). Every candidate (each matching `<meta>`, each JSON-LD entry) is tried in that order, so a broken `og:image:secure_url` never hides a good `og:image`. Resolved against `<base href>` (if http(s)) then the page URL; only http(s) results on ports 80/443 are kept.
- JSON-LD: up to 10 scripts of ≤ 256 KB, `JSON.parse` (failures ignored), walked through arrays and `@graph` to depth 6; a node whose `@type` is or includes `Recipe`.
- Cleaning (`cleanPreviewText`): decode HTML character references (numeric and the common named ones; JSON-LD text arrives undecoded), strip tags, remove control characters and bidi controls (embeddings, overrides, isolates, U+061C, LRM/RLM), collapse whitespace, trim, cap by code points with "…". Empty → null.

## 6. Dashboard

- **Detail block `link_preview`** (`{ type: "link_preview", title?, field }`, spec 01 note): the Recipes sidebar shows it, titled "Source", last (after the ingredients and the rating; the "Source" row of the key-value block is gone). The page passes the stored view in; the block never fetches.
- **Card (ready with a title or a description):** a bordered card-stock card (`--card`, `--border`, `--shadow-card`, 10px corners) that is one link (new tab, `rel="noopener noreferrer"`): the site (or domain) in small pencil sans, the title in the serif (`.t-title` scale down, two lines max), the description in pencil, clamped to three lines. No thumbnail (L12). The accessible name is the title plus "(opens in a new tab)".
- **Plain row (no metadata, failed, pending, none, YouTube):** the domain as a link with an external-link icon and the path in pencil, on one line, truncating. Nothing else, no error copy, no spinner.
- **Below either:** a quiet line: "Preview from Dec 8" / "Fetching the preview…" (pending, with no spinner; the client re-renders the page every 2 s, six times, then stops; "Fetching" is also shown for 20 s after a save while no row exists yet) and the ghost **Refresh preview** button (refreshable links on active records only; hidden while "Fetching"). Busy: "Refreshing…" (`busy` prop; the icon stays still: no spinner anywhere); after: the page re-renders; refused or failed: one sentence in pencil ("Try again in 25 seconds.", "That page couldn't be read just now. The link still works.") in a polite live region; the last good preview stays.
- **Placement:** in the Recipes sidebar (last) from `lg`, where the sidebar is a column. Below `lg` the leading sidebar stacks above the method, so the block is rendered at the end of the page instead (after the method and "Your tweaks", just above the "Last change" footer): the renderer emits it in both places and CSS shows one (`max-lg:hidden` / `lg:hidden`). The "Fetching" re-renders come from one `LinkPreviewPoller` per page, rendered by the detail renderer, never by the block. The review asked for the switch at `md`; between `md` and `lg` the sidebar is still stacked above the method, so `lg` is where the reason for moving it ends.
- **Quota note:** with `quota_full`, one pencil line with an image-off icon: "Its photo wasn't added: your photo storage is full." + link "Settings → Storage".
- **Photo caption** for `origin: "source_link"`: "Photo from <site>", linked to the page.
- **History / provenance:** a `system` revision reads **"Link preview"** with a small chain-link glyph in pencil; never the agent's blue. (Draft wording "Recipe box" changed during the build: the label should say what acted, and the app is not only recipes.)

## 7. MCP and agents

- No tool change. `upsert_record` may set `source_url` (as before); the server may then add a photo as a system action. The Recipes skill and the `source_url` description say so: "the dashboard may add the page's photo; never send photo yourself".
- `get_record` returns the photo like any field (with `origin`); history entries from the system carry `actor: "system"`.
- The fetch runs after the tool's response (L3); an MCP call never waits for a site.

## 8. Seed

`seedDemo` runs `syncAfterWrite` for every seeded recipe with a link, with a **fixture fetcher** that serves bundled HTML files (`packages/db/scripts/seed/link-pages/*.html`, text written for this project, no copied site text) and refuses everything else (`network`): no network at seed time. Pad Thai, Pork Carnitas Tacos and Kimchi Fried Rice get full previews; Shakshuka links to a page with no metadata (the plain row). Every seeded recipe with a link already has a photo, so no photo changes (`had_photo`) and no image is fetched.

## 9. Configuration

| Variable | Default | |
|---|---|---|
| `LINK_PREVIEWS` | `on` | `off` disables every fetch (tests, E2E, an offline deployment): syncs do nothing, `refreshable` is false (no Refresh button), Refresh answers `INVALID_STATE`; stored previews still render. |

Limits (domain `DEFAULT_LINK_PREVIEW_LIMITS`): 20 page fetches per user per minute (no global cap), 30 s refresh cooldown per link, pending stale after 60 s, other URLs' rows pruned after 30 days.

## 10. Tests (required)

- **Fetcher** (`packages/media/test/link-fetch/*`, fake DNS + fake transport, plus one loopback-only test of the pinned transport): every blocked IPv4/IPv6 class incl. mapped/compatible/NAT64/6to4/Teredo forms and the metadata addresses; a host with one public and one private address; IP literals in odd notations; credentials stripped; scheme/port refusals; redirects into private space, relative redirects, the redirect cap; oversize by header and by stream, and after gzip; wrong content types; timeout (stalled body); no address in any failure; no cookie/authorization header sent.
- **Parser** (`packages/media/test/link-fetch/html-meta-reader.test.ts` + `packages/domain/test/link-preview/*`): precedence, JSON-LD shapes (`@graph`, lists, `ImageObject`, broken JSON), entities, tags in text, caps, relative and hostile image URLs, `<base>`.
- **Domain service** (`packages/domain/test/link-preview/service.test.ts`, InMemory UoW + fake fetcher/reader + fake media): fetch on create and on link change only; YouTube never fetched; existing photo kept; declined remembered (edit and undo); quota full skipped quietly; rate limit and cooldown; failures stored; agent path (an agent create with a link gets the photo through a `system` revision; an agent may still not send `photo`); the post-commit hook fires only after commit and not for rolled-back or staged writes.
- **DB** (PGlite): repo contract (both adapters), RLS isolation and FK oracle, catalog grants, the revisions actor CHECK.
- **Web**: block rendering (full, plain, pending, quota note, no thumbnail), placement below / from `lg`, refresh button states, caption wording, provenance of a system revision.

## Change (2026-12-08): public demo (spec 09)

For a read-only principal only `get` runs; `refresh` and `syncAfterWrite` answer `READ_ONLY_DEMO` before any fetch, and read-only services install no post-commit hook, so a visitor never triggers a fetch. `refreshLinkPreviewAction` returns `{ ok: false, readOnly: true }`, which opens the demo dialog.
