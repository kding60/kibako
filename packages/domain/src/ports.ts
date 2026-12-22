// Ports: the seam between @core/domain and adapters (@core/db, in-memory fakes).
// This file is the contract; repoContractTests (src/testing/repo-contract.ts) keeps both adapters honest.

export type CaptureMode = "auto" | "suggest" | "explicit";
export type RecordStatus = "active" | "archived";
export type RevisionOp = "create" | "update" | "archive" | "restore" | "revert";
export type PendingOp = "create" | "update" | "archive";
export type PendingStatus = "pending" | "approved" | "rejected" | "superseded" | "failed";
export type PendingReason =
  | "capture_mode_suggest"
  | "non_additive_update"
  | "agent_archive"
  | "explicit_pack";
export type JsonObject = Record<string, unknown>;

export interface Actor {
  kind: "agent" | "user";
  /** MCP client name, or "dashboard". */
  detail: string | null;
}

export interface RecordEntity {
  id: string;
  userId: string;
  packType: string;
  schemaVersion: number;
  status: RecordStatus;
  data: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Who a revision is attributed to. `system` (2026-12-08, spec 08): a change the server derived on its
 * own, today only the photo taken from a record's source link. No service caller can act as
 * `system`; only `LinkPreviewService` writes such revisions.
 */
export type RevisionActorKind = "agent" | "user" | "system";

export interface RevisionEntity {
  id: string;
  /** Monotonic per database; the only valid ordering key for "latest". */
  seq: number;
  recordId: string;
  userId: string;
  packType: string;
  operation: RevisionOp;
  schemaVersion: number;
  previousData: JsonObject | null;
  newData: JsonObject | null;
  previousStatus: RecordStatus | null;
  newStatus: RecordStatus;
  actor: RevisionActorKind;
  actorDetail: string | null;
  revertsRevisionId: string | null;
  /**
   * How a pending change was approved into this revision (E2E review): `"dashboard"` (the user in
   * the web Inbox), `"chat"` (an MCP Apps card via `resolve_pending`), `null` = not an approval
   * (a direct write). Approval revisions are attributed to the agent whose content they carry, so
   * without this a dashboard approval would look like the agent edited the record directly.
   */
  approvedVia: ApprovedVia | null;
  createdAt: Date;
}

export type ApprovedVia = "dashboard" | "chat";

/** Revision insert shape: `approvedVia` may be omitted (= null, a direct write). */
export type RevisionInsert = Omit<RevisionEntity, "id" | "seq" | "userId" | "createdAt" | "approvedVia"> & {
  approvedVia?: ApprovedVia | null;
};

export interface PendingChangeEntity {
  id: string;
  userId: string;
  packType: string;
  recordId: string;
  operation: PendingOp;
  /** create: full validated data; update: merge patch as sent; archive: null. */
  payload: JsonObject | null;
  schemaVersion: number;
  reason: PendingReason;
  actorDetail: string | null;
  status: PendingStatus;
  failure: unknown | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

// ---- Repository limits: ONE source of truth for every adapter (InMemory + Drizzle). ----

export interface RepoLimit {
  /** Used when the caller passes no limit (or a non-finite one). */
  readonly default: number;
  /** Larger requests are clamped to this. Values < 1 are clamped to 1; fractions are truncated. */
  readonly max: number;
}

export const REPO_LIMITS = {
  /** `records.list` page size. */
  recordsList: { default: 50, max: 100 },
  /**
   * `records.listActive`: every active record of a pack, for signal evaluation (attention groups,
   * Home highlights). A personal pack holds at most a few thousand records; past this the result
   * says `truncated` instead of silently dropping people.
   */
  activeRecords: { default: 5000, max: 5000 },
  /** `records.search` result count. */
  search: { default: 20, max: 50 },
  /** `revisions.listForRecord`. */
  revisionsForRecord: { default: 50, max: 500 },
  /** `revisions.listRecent` (activity feed). */
  revisionsRecent: { default: 20, max: 200 },
  /** `pending.list`. */
  pendingList: { default: 50, max: 200 },
  /** `links.listInbound` ("Linked from"). */
  inboundLinks: { default: 20, max: 100 },
} as const satisfies Record<string, RepoLimit>;

/** Clamp a caller-supplied limit to `[1, limit.max]` (integer); missing / non-finite → `limit.default`. */
export function clampLimit(value: number | undefined, limit: RepoLimit): number {
  if (value === undefined || !Number.isFinite(value)) return limit.default;
  return Math.min(limit.max, Math.max(1, Math.trunc(value)));
}

/** Score of a record whose search text matches the query only as a substring. */
export const SUBSTRING_MATCH_SCORE = 0.1;

export interface SearchQuery {
  packType?: string;
  /** `undefined` or `[]` → `["active"]`. */
  statuses?: RecordStatus[];
  /** Top-level JSONB containment (`data @> filters`): scalar equality, arrays contain all given elements. */
  filters?: JsonObject;
  /**
   * Lexical query; blank → ignored. A record matches if its search text contains the query as a
   * case-insensitive substring OR contains every whitespace-separated token as a whole word.
   * Only plain words are contractual: services must NOT rely on operator syntax (OR, `-word`,
   * quotes), which one adapter (Postgres websearch_to_tsquery) interprets and another does not.
   */
  text?: string;
  /** REPO_LIMITS.search: default 20, clamped to 1..50. */
  limit?: number;
  /** Only records that link to this record id (any link field); unknown / malformed id → no match. */
  linkedTo?: string;
}

export interface RecordRepo {
  /** `null` for unknown ids, malformed ids and other tenants' ids (indistinguishable). */
  findById(id: string): Promise<RecordEntity | null>;
  /**
   * Like `findById` (same visibility: `null` for unknown, malformed and other tenants' ids) but also
   * takes a row lock until the surrounding tenant transaction ends (`SELECT … FOR UPDATE`), so a
   * concurrent read-modify-write of the same record waits and then sees the committed state
   * (lost-update protection). Every service read-modify-write path (update, archive, restore,
   * revert, approve) must read the record through this, never through `findById`. Adapters that
   * serialize whole transactions (InMemoryUnitOfWork) satisfy this by behaving like `findById`.
   */
  lockById(id: string): Promise<RecordEntity | null>;
  /**
   * This tenant's records among `ids`, any status, in no particular order. Unknown, malformed and
   * other tenants' ids are left out (indistinguishable); duplicates are returned once.
   */
  findByIds(ids: readonly string[]): Promise<RecordEntity[]>;
  /**
   * Active records of `packType` whose `data[field]` equals `fields[field]` for EVERY given field.
   * Only JSON *string* values match (numbers, booleans, arrays, objects never do). Both sides are
   * trimmed (JS `String.prototype.trim` whitespace, i.e. Unicode spaces and line terminators) and
   * lower-cased; case folding is only guaranteed for ASCII (Postgres `lower()` depends on the DB locale).
   * Empty `fields` → `[]` (nothing can be a duplicate). Newest (updatedAt, id) first.
   */
  findByIdentity(packType: string, fields: Record<string, string>): Promise<RecordEntity[]>;
  /**
   * Inserts an active record. Without `id` the adapter generates a UUID. A caller-supplied `id`
   * (only for approving a pending create, whose id was pre-allocated) that is already taken — by
   * this tenant or any other — throws `IdConflictError` without saying which; the transaction must
   * then be abandoned (let the error propagate: Postgres has aborted it).
   */
  insert(r: {
    id?: string;
    packType: string;
    schemaVersion: number;
    data: JsonObject;
    searchText: string;
  }): Promise<RecordEntity>;
  /**
   * Sets only the given fields and bumps updatedAt (never backwards). Throws `RecordNotFoundError`
   * if the record does not exist for this tenant. There is no delete: archiving is a status change.
   */
  update(
    id: string,
    p: { data?: JsonObject; status?: RecordStatus; schemaVersion?: number; searchText?: string },
  ): Promise<RecordEntity>;
  /**
   * Score: no `text` → 0. Substring-only match → exactly `SUBSTRING_MATCH_SCORE` (0.1). All tokens
   * matched as whole words → `0.1 + r` with r in (0, 1] (relevance; adapter-specific), so a word
   * match always outranks a substring-only match. Order: score desc, updatedAt desc, id desc.
   */
  search(q: SearchQuery): Promise<Array<RecordEntity & { score: number }>>;
  /**
   * Keyset pagination on (updatedAt, id) desc. `status` undefined → every status.
   * Limit: REPO_LIMITS.recordsList (default 50, max 100). `nextCursor` is opaque and `null` on the
   * last page; a cursor this adapter did not issue (malformed / tampered) throws `InvalidCursorError`.
   * `cursor: ""` means "first page".
   */
  list(q: {
    packType: string;
    status?: RecordStatus;
    limit?: number;
    cursor?: string;
    /** Top-level JSONB containment, as in `SearchQuery.filters` (e.g. `{ kind: "book" }`). */
    filters?: JsonObject;
  }): Promise<{ items: RecordEntity[]; nextCursor: string | null }>;
  /**
   * Every active record of `packType`, newest (updatedAt, id) first, without paging (2026-12-07):
   * signals and attention groups must see the whole pack, not one page. Limit:
   * REPO_LIMITS.activeRecords (default and max 5000); `truncated` is true when more exist.
   */
  listActive(q: {
    packType: string;
    limit?: number;
    /** Top-level JSONB containment, as in `SearchQuery.filters`. */
    filters?: JsonObject;
  }): Promise<{ items: RecordEntity[]; truncated: boolean }>;
  /** Active records only. */
  countsByPack(): Promise<Record<string, number>>;
}

export interface RevisionRepo {
  /** Append-only: there is no update or delete. */
  insert(r: RevisionInsert): Promise<RevisionEntity>;
  /** Newest first by seq. Limit: REPO_LIMITS.revisionsForRecord (default 50, max 500). */
  listForRecord(recordId: string, limit?: number): Promise<RevisionEntity[]>;
  latestForRecord(recordId: string): Promise<RevisionEntity | null>;
  /**
   * Number of revisions of `recordId` (unlimited, never clamped). With `afterSeq`, only those with
   * `seq > afterSeq` (the stale-undo guard's real "newer revisions" count). Unknown/foreign → 0.
   */
  countForRecord(recordId: string, afterSeq?: number): Promise<number>;
  findById(id: string): Promise<RevisionEntity | null>;
  /** Newest first by seq, across all records. Limit: REPO_LIMITS.revisionsRecent (default 20, max 200). */
  listRecent(limit?: number): Promise<RevisionEntity[]>;
}

export interface PendingListQuery {
  status?: PendingStatus;
  packType?: string;
  limit?: number;
  /** Default "newest". */
  order?: "newest" | "oldest";
  /** Keyset cursor: the id of the last change of the previous page. */
  after?: string;
}

export interface PendingChangeRepo {
  insert(
    p: Omit<PendingChangeEntity, "id" | "userId" | "status" | "failure" | "createdAt" | "resolvedAt">,
  ): Promise<PendingChangeEntity>;
  findById(id: string): Promise<PendingChangeEntity | null>;
  /**
   * Newest first by insertion order (not createdAt); `order: "oldest"` reverses it. `after` (keyset
   * paging): only changes strictly after the change with that id in the chosen order; an `after` id
   * that is unknown, malformed or another tenant's → `[]`. Limit: REPO_LIMITS.pendingList
   * (default 50, max 200).
   */
  list(q: PendingListQuery): Promise<PendingChangeEntity[]>;
  /** status = pending, oldest first by insertion order (the order approvals re-merge in). */
  listPendingForRecord(recordId: string): Promise<PendingChangeEntity[]>;
  /**
   * Atomic compare-and-set `pending` → `status` (sets failure, resolvedAt). Throws
   * `RecordNotFoundError` if the change does not exist for this tenant and `StaleStateError` if it
   * is no longer `pending` (nothing changed) — so two concurrent approvals cannot both succeed.
   */
  resolve(
    id: string,
    status: Exclude<PendingStatus, "pending">,
    failure?: unknown,
  ): Promise<PendingChangeEntity>;
  countPending(): Promise<number>;
}

export interface ViewConfigRepo {
  get(packType: string): Promise<unknown | null>;
  upsert(packType: string, override: unknown): Promise<void>;
  remove(packType: string): Promise<void>;
}

export interface PackSetting {
  enabled: boolean;
  captureMode: CaptureMode | null;
}

export interface PackSettingsRepo {
  get(packType: string): Promise<PackSetting | null>;
  upsert(packType: string, s: Partial<PackSetting>): Promise<void>;
  listAll(): Promise<Record<string, PackSetting>>;
}

/** Per-user, pack-independent settings (E2E review). */
export interface UserSettings {
  /**
   * Allow approving/rejecting pending changes from an MCP Apps chat card (`resolve_pending`).
   * Default false: the server cannot prove a card button (not the model) made the call.
   */
  allowChatApprovals: boolean;
}

export const DEFAULT_USER_SETTINGS: Readonly<UserSettings> = Object.freeze({ allowChatApprovals: false });

export interface UserSettingsRepo {
  /** The tenant's settings; defaults (`DEFAULT_USER_SETTINGS`) when no row exists. */
  get(): Promise<UserSettings>;
  /** Changes only the given keys (creating the row with defaults for the rest); returns the result. */
  update(p: Partial<UserSettings>): Promise<UserSettings>;
}

// ---- Media (spec 07 §3). ----

export type MediaStatus = "uploading" | "ready" | "deleting";
export type MediaSize = "s" | "m" | "l";

export interface MediaKeys {
  /** Object-store keys of the three stored sizes (480 / 1200 / 1600 wide). */
  s: string;
  m: string;
  l: string;
}

export interface MediaEntity {
  id: string;
  userId: string;
  /** The record it was first saved into (one upload belongs to one record); null until then. */
  recordId: string | null;
  status: MediaStatus;
  keys: MediaKeys;
  /** Content type of the stored sizes ("image/webp"). */
  contentType: string;
  /** The three stored sizes together: what the quota counts. */
  bytes: number;
  /** Of the large size. */
  width: number;
  height: number;
  createdAt: Date;
  attachedAt: Date | null;
  /** When the record's current data stopped referencing it ("held for undo"); null = in use. */
  detachedAt: Date | null;
}

export interface MediaUsageTotals {
  /** Bytes counted towards the quota: not held for undo, not being deleted. */
  usedBytes: number;
  usedCount: number;
  /** Bytes of photos held only for undo (replaced or removed), freed by GC after the hold. */
  heldBytes: number;
  heldCount: number;
  /** Earliest `detachedAt` of a held photo (the next one to be freed is `oldestDetachedAt + hold`). */
  oldestDetachedAt: Date | null;
  /** Part of `used`: uploads not (yet) saved to a record (`attachedAt` null), freed by GC after a day. */
  unsavedBytes: number;
  unsavedCount: number;
}

/** The GC predicate's cut-offs (see `MediaRepo.listGcCandidates`). */
export interface MediaGcCutoffs {
  uploadsBefore: Date;
  detachedBefore: Date;
}

export interface MediaRepo {
  /** New row in status `uploading`. Times come from the domain clock. */
  insert(m: {
    id: string;
    keys: MediaKeys;
    contentType: string;
    bytes: number;
    width: number;
    height: number;
    createdAt: Date;
  }): Promise<MediaEntity>;
  /** `null` for unknown, malformed and other tenants' ids (indistinguishable). Any status. */
  findById(id: string): Promise<MediaEntity | null>;
  /**
   * Fills in a reserved `uploading` row once the image is processed. Throws `RecordNotFoundError`
   * when there is no such `uploading` row for this tenant.
   */
  recordProcessed(
    id: string,
    p: { contentType: string; bytes: number; width: number; height: number },
  ): Promise<void>;
  /**
   * `uploading` → `ready`. Throws `RecordNotFoundError` when there is no such `uploading` row for this
   * tenant (e.g. it was discarded or collected meanwhile).
   */
  markReady(id: string): Promise<void>;
  /**
   * Atomically, only on a `ready` row that is unattached or already `recordId`'s: sets `recordId`
   * (if unset), `attachedAt` (if unset), clears `detachedAt`. `false` when no row matched (unknown,
   * another tenant's, not `ready` — e.g. marked `deleting` by a concurrent GC — or another record's).
   */
  attach(id: string, recordId: string, at: Date): Promise<boolean>;
  /** Sets `detachedAt` (only on an attached `ready` row; otherwise a no-op). */
  detach(id: string, at: Date): Promise<void>;
  /** Sets status `deleting` on the given rows of this tenant, unconditionally (account purge, failed uploads). */
  markDeleting(ids: readonly string[]): Promise<void>;
  /**
   * Sets status `deleting` on those of `ids` that STILL match the GC predicate for `cutoffs` (re-stated
   * in the UPDATE, so a row attached or re-attached since it was listed is left alone). Returns the ids
   * it marked: only their objects may be deleted.
   */
  markCollectable(ids: readonly string[], cutoffs: MediaGcCutoffs): Promise<string[]>;
  /**
   * The given rows' objects are gone (or were never written): status `deleting`, `bytes` 0. The row
   * stays, so it still counts as an upload attempt in the rate window (`countCreatedSince`).
   */
  markObjectless(ids: readonly string[]): Promise<void>;
  /** Deletes this tenant's objectless rows (`deleting`, 0 bytes) created before `before`, in one statement. */
  removeObjectless(before: Date): Promise<number>;
  /** Deletes the given rows of this tenant (unknown ids are ignored). */
  remove(ids: readonly string[]): Promise<void>;
  usage(): Promise<MediaUsageTotals>;
  /** Rows created at or after `since` (any status): the per-minute upload limit. */
  countCreatedSince(since: Date): Promise<number>;
  /**
   * Serializes this tenant's uploads until the surrounding transaction ends (Postgres: a
   * transaction-scoped advisory lock), so two concurrent uploads cannot both pass the quota check.
   */
  lockForUpload(): Promise<void>;
  /** In-use photos (attached, not held, `ready`), largest first, then newest. Max 50. */
  listLargestInUse(limit: number): Promise<MediaEntity[]>;
  /**
   * GC candidates: `deleting` rows; unattached rows (`uploading` / `ready`) created before
   * `uploadsBefore`; held rows detached before `detachedBefore`. Oldest first, at most `limit`.
   */
  listGcCandidates(q: MediaGcCutoffs & { limit: number }): Promise<MediaEntity[]>;
  /** Every row of this tenant, any status (account purge). */
  listAll(): Promise<MediaEntity[]>;
}

// ---- Link previews (spec 08 §2). ----
export type LinkPreviewStatus = "pending" | "ready" | "failed";
/**
 * What happened to the page's photo: `applied` (it became the record's photo), `declined` (the user
 * removed or replaced that photo: never added again for this record and URL), `had_photo` (the record
 * already had one), `no_image`, `quota_full`, `failed` (download or processing failed), `none` (not
 * decided yet).
 */
export type LinkPhotoState =
  | "none"
  | "applied"
  | "declined"
  | "had_photo"
  | "no_image"
  | "quota_full"
  | "failed";

export interface LinkPreviewMetadata {
  title: string | null;
  siteName: string | null;
  description: string | null;
  finalUrl: string | null;
  imageUrl: string | null;
}

export interface LinkPreviewEntity extends LinkPreviewMetadata {
  id: string;
  userId: string;
  recordId: string;
  url: string;
  status: LinkPreviewStatus;
  /** Failure code (spec 08 §4), null unless `failed`. */
  failure: string | null;
  photoState: LinkPhotoState;
  imageMediaId: string | null;
  attemptedAt: Date;
  fetchedAt: Date | null;
  createdAt: Date;
}

export interface LinkPreviewRepo {
  /** The row of (record, url), or null. Unknown / other tenants' records → null. */
  find(recordId: string, url: string): Promise<LinkPreviewEntity | null>;
  /**
   * Starts a fetch attempt: inserts the row (status `pending`, photo state `none`) or, when it exists,
   * sets status `pending`, clears `failure` and sets `attemptedAt`. Metadata and photo state of an
   * existing row are kept. Times come from the domain clock.
   */
  claim(recordId: string, url: string, at: Date): Promise<LinkPreviewEntity>;
  /** Sets the given fields of the row `id` (this tenant only). Throws `RecordNotFoundError` when missing. */
  update(
    id: string,
    p: Partial<
      LinkPreviewMetadata &
        Pick<
          LinkPreviewEntity,
          "status" | "failure" | "photoState" | "imageMediaId" | "attemptedAt" | "fetchedAt"
        >
    >,
  ): Promise<LinkPreviewEntity>;
  /**
   * Serializes this tenant's fetch claims until the transaction ends (Postgres: a transaction-scoped
   * advisory lock), so concurrent saves cannot all pass the per-minute limit.
   */
  lockForFetch(): Promise<void>;
  /**
   * Logs one outbound page fetch of this tenant at `at` (refreshes included) and deletes this
   * tenant's log entries older than an hour before `at`.
   */
  recordAttempt(at: Date): Promise<void>;
  /** Logged page fetches of this tenant at or after `since` (the per-user fetch limit). */
  countAttemptsSince(since: Date): Promise<number>;
  /** Deletes the record's rows for other URLs than `keepUrl` whose `attemptedAt` is before `before`. */
  pruneOtherUrls(recordId: string, keepUrl: string | null, before: Date): Promise<number>;
}

// ---- Covers (2026-12-11). ----
/**
 * `pending`: a lookup is running; `found`: a match (its image is linked, never stored); `none`: no
 * confident match; `failed`: the provider could not be reached (tried again on a later save after a
 * day); `removed`: the person removed the cover (never looked up again for this record).
 */
export type CoverStatus = "pending" | "found" | "none" | "failed" | "removed";

export interface CoverEntity {
  id: string;
  userId: string;
  recordId: string;
  /** What the last lookup was for (`coverLookupKey`): a new title, creator, year or kind looks again. */
  lookupKey: string;
  status: CoverStatus;
  provider: string | null;
  imageUrl: string | null;
  largeImageUrl: string | null;
  sourceUrl: string | null;
  attemptedAt: Date;
  createdAt: Date;
}

export type CoverState = Pick<
  CoverEntity,
  "lookupKey" | "status" | "provider" | "imageUrl" | "largeImageUrl" | "sourceUrl" | "attemptedAt"
>;

export interface CoverRepo {
  /** The record's row, or null. Unknown / other tenants' records → null. */
  find(recordId: string): Promise<CoverEntity | null>;
  /** The rows of these records (any status), in no particular order. */
  listFor(recordIds: readonly string[]): Promise<CoverEntity[]>;
  /** Inserts or replaces the record's one row. Throws `RecordNotFoundError` for an unknown record. */
  put(recordId: string, state: CoverState): Promise<CoverEntity>;
}

// ---- Links between records (2026-12-11). ----
/**
 * One row of the `record_links` index: record `fromRecordId` names `toRecordId` in the field at
 * `path` ("/related"). Derived from record data by the write path, never written on its own.
 */
export interface RecordLinkEntity {
  fromRecordId: string;
  toRecordId: string;
  path: string;
  createdAt: Date;
}

export interface InboundLink {
  /** The record holding the link (always active). */
  record: RecordEntity;
  path: string;
  linkedAt: Date;
}

export interface RecordLinkRepo {
  /**
   * Adds links from `fromRecordId` (an existing link is left as it is). Throws `RecordNotFoundError`
   * when either end is not this tenant's record; the transaction must then be abandoned.
   */
  add(fromRecordId: string, links: readonly { path: string; toRecordId: string }[], at: Date): Promise<void>;
  /** Removes these links from `fromRecordId` (missing ones are ignored). */
  remove(fromRecordId: string, links: readonly { path: string; toRecordId: string }[]): Promise<void>;
  /** Every stored link from `fromRecordId`, in no particular order. */
  listFrom(fromRecordId: string): Promise<RecordLinkEntity[]>;
  /** Every stored link with either end in `recordIds`, newest first (cards show both directions). */
  listTouching(recordIds: readonly string[]): Promise<RecordLinkEntity[]>;
  /**
   * Active records linking to `toRecordId`, newest link first (then source id). Limit:
   * REPO_LIMITS.inboundLinks (default 20, max 100); `truncated` is true when more exist.
   */
  listInbound(toRecordId: string, limit?: number): Promise<{ items: InboundLink[]; truncated: boolean }>;
}

export interface TenantRepos {
  covers: CoverRepo;
  links: RecordLinkRepo;
  linkPreviews: LinkPreviewRepo;
  media: MediaRepo;
  records: RecordRepo;
  revisions: RevisionRepo;
  pending: PendingChangeRepo;
  viewConfigs: ViewConfigRepo;
  packSettings: PackSettingsRepo;
  userSettings: UserSettingsRepo;
}

/** One database transaction scoped to one tenant. Repos must not escape `fn`. Throwing rolls back. */
export interface UnitOfWork {
  forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  uuid(): string;
}
