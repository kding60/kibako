# 03 — Ports, Validation Gate, Write Policy & Services (`@core/domain`)

## 1. Ports (`packages/domain/src/ports.ts`) — the seam between domain and db

> **The code file `packages/domain/src/ports.ts` is canonical** (it adds `seq` on RevisionEntity, `PackSetting`, `JsonObject`). The sketch below is explanatory.

```ts
export type RecordStatus = "active" | "archived";
export type RevisionOp = "create" | "update" | "archive" | "restore" | "revert";
export type PendingOp = "create" | "update" | "archive";
export type PendingStatus = "pending" | "approved" | "rejected" | "superseded" | "failed";
export type PendingReason =
  | "capture_mode_suggest"
  | "non_additive_update"
  | "agent_archive"
  | "explicit_pack";
export interface Actor {
  kind: "agent" | "user";
  detail: string | null;
} // detail: MCP client name | "dashboard"

export interface RecordEntity {
  id: string;
  userId: string;
  packType: string;
  schemaVersion: number;
  status: RecordStatus;
  data: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}
export interface RevisionEntity {
  id: string;
  recordId: string;
  userId: string;
  packType: string;
  operation: RevisionOp;
  schemaVersion: number;
  previousData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  previousStatus: RecordStatus | null;
  newStatus: RecordStatus;
  actor: Actor["kind"];
  actorDetail: string | null;
  revertsRevisionId: string | null;
  createdAt: Date;
}
export interface PendingChangeEntity {
  id: string;
  userId: string;
  packType: string;
  recordId: string;
  operation: PendingOp;
  payload: Record<string, unknown> | null;
  schemaVersion: number;
  reason: PendingReason;
  actorDetail: string | null;
  status: PendingStatus;
  failure: unknown | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface SearchQuery {
  packType?: string;
  statuses?: RecordStatus[];
  filters?: Record<string, unknown>;
  text?: string;
  limit?: number;
}

export interface RecordRepo {
  findById(id: string): Promise<RecordEntity | null>;
  lockById(id: string): Promise<RecordEntity | null>; // M3: findById + SELECT … FOR UPDATE (read-modify-write paths)
  findByIdentity(packType: string, fields: Record<string, string>): Promise<RecordEntity[]>; // active only, case-insensitive trimmed equality on each field
  insert(r: {
    id?: string;
    packType: string;
    schemaVersion: number;
    data: Record<string, unknown>;
    searchText: string;
  }): Promise<RecordEntity>;
  update(
    id: string,
    p: { data?: Record<string, unknown>; status?: RecordStatus; schemaVersion?: number; searchText?: string },
  ): Promise<RecordEntity>; // sets updatedAt
  search(q: SearchQuery): Promise<Array<RecordEntity & { score: number }>>;
  list(q: {
    packType: string;
    status?: RecordStatus;
    limit?: number;
    cursor?: string;
  }): Promise<{ items: RecordEntity[]; nextCursor: string | null }>; // keyset on (updated_at, id) desc
  countsByPack(): Promise<Record<string, number>>; // active only
}
export interface RevisionRepo {
  insert(r: Omit<RevisionEntity, "id" | "userId" | "createdAt">): Promise<RevisionEntity>;
  listForRecord(recordId: string, limit?: number): Promise<RevisionEntity[]>; // newest first, ordered by seq DESC (never created_at)
  latestForRecord(recordId: string): Promise<RevisionEntity | null>;
  countForRecord(recordId: string, afterSeq?: number): Promise<number>; // M3 review: exact count (seq > afterSeq)
  findById(id: string): Promise<RevisionEntity | null>;
  listRecent(limit?: number): Promise<RevisionEntity[]>; // activity feed
}
export interface PendingChangeRepo {
  insert(
    p: Omit<PendingChangeEntity, "id" | "userId" | "status" | "failure" | "createdAt" | "resolvedAt">,
  ): Promise<PendingChangeEntity>;
  findById(id: string): Promise<PendingChangeEntity | null>;
  list(q: {
    status?: PendingStatus;
    packType?: string;
    limit?: number;
    order?: "newest" | "oldest"; // M3 review; default newest (by insertion seq)
    after?: string; // M3 review: keyset — only changes after this id in the chosen order; unknown id → []
  }): Promise<PendingChangeEntity[]>;
  listPendingForRecord(recordId: string): Promise<PendingChangeEntity[]>;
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
export interface PackSettingsRepo {
  get(packType: string): Promise<{ enabled: boolean; captureMode: CaptureMode | null } | null>;
  upsert(packType: string, s: { enabled?: boolean; captureMode?: CaptureMode | null }): Promise<void>;
  listAll(): Promise<Record<string, { enabled: boolean; captureMode: CaptureMode | null }>>;
}

export interface TenantRepos {
  records: RecordRepo;
  revisions: RevisionRepo;
  pending: PendingChangeRepo;
  viewConfigs: ViewConfigRepo;
  packSettings: PackSettingsRepo;
}
export interface UnitOfWork {
  forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T>;
} // one DB transaction
export interface Clock {
  now(): Date;
}
export interface IdGenerator {
  uuid(): string;
}
```
**Pinned port behaviour** (doc comments in `ports.ts` are normative; every item is asserted by the shared contract suite against both adapters): limits come from `REPO_LIMITS` (`records.list` default 50 / max 100, `search` 20 / 50, `revisions.listForRecord` 50 / 500, `revisions.listRecent` 20 / 200, `pending.list` 50 / 200; `clampLimit` truncates and clamps to ≥ 1); `records.list({ status: undefined })` → all statuses, `search` with `statuses` undefined or `[]` → `["active"]`; search score = 0 without text, exactly `SUBSTRING_MATCH_SCORE` (0.1) for a substring-only match, `0.1 + r` (r ∈ (0, 1]) when every query token matches as a whole word; order score desc, `updatedAt` desc, `id` desc; only plain words are contractual (no OR / `-x` / quotes); malformed or tampered cursor → `InvalidCursorError`; `findByIdentity` matches only JSON string values, trimmed (JS `trim` whitespace) and lower-cased on both sides, empty `fields` → `[]`; `records.update` / `pending.resolve` on a missing id → `RecordNotFoundError`; `pending.resolve` only transitions a `pending` row, else `StaleStateError` (nothing changed); `records.insert` with a taken id (any tenant) → `IdConflictError`; pending changes are ordered by insertion, not `createdAt`. All these error classes live in `@core/domain` (`errors.ts`) and are re-exported by `@core/db`.

Domain ships `InMemoryUnitOfWork` (in `src/testing/`, exported via `@core/domain/testing`) implementing the same semantics (including rollback on throw via snapshot) for fast service unit tests. The db integration suite runs a **shared contract test** (`repoContractTests(makeUow)`) against both InMemory and Drizzle implementations so the fake can't drift.

## 2. Validation Gate (`validateRecord`)

```ts
export interface GateError {
  path: string /* JSON Pointer, e.g. "/ingredients/2/quantity" */;
  code: string /* zod issue code */;
  message: string;
  expected?: string;
  received?: string;
}
export type GateResult<T> = { ok: true; data: T } | { ok: false; errors: GateError[]; hint: string };
export function validateRecord(pack: PackDefinition, data: unknown): GateResult<Record<string, unknown>>;
```

- Uses `pack.schema.safeParse`. Applies defaults (output data is the parsed value).
- `unrecognized_keys` errors list each unknown key and, if a schema key is within edit distance 2, `expected` = "did you mean 'x'?".
- `hint`: one compact sentence for the agent: `"Fix the N listed fields and call upsert_record again; call get_schema('recipes') for the full contract."`
- Errors capped at 20, sorted by path.

## 3. Write policy (pure functions, `src/write-policy.ts`)

```ts
export function effectiveCaptureMode(
  packDefault: CaptureMode,
  userSetting: CaptureMode | null,
  requested?: "auto" | "suggest",
): { mode: "auto" | "suggest"; reason?: PendingReason };
// strictness: auto < suggest < explicit.
// base = userSetting ?? packDefault
// base "explicit": requested === "auto" ? auto : suggest (reason explicit_pack)
// base "suggest": suggest (reason capture_mode_suggest)  -- requested auto cannot loosen
// base "auto":    requested === "suggest" ? suggest (capture_mode_suggest) : auto

export function classifyUpdate(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
): { additive: boolean; changedPaths: string[]; destructivePaths: string[] };
```
Definitive rule, applied recursively per key `k` of `prev`:

- `prev[k]` is _empty_ (`undefined`, `null`, `""`, `[]`, `{}`) → any `next[k]` is additive.
- `k` missing from `next` (removed) → destructive.
- both arrays → additive iff every element of `prev[k]` appears in `next[k]` (deep-equal, multiset count respected); i.e. appends and re-orders are additive, removals/edits of existing elements are destructive.
- both plain objects → recurse.
- otherwise (scalars incl. booleans and dates, or type change) → additive iff deep-equal.
  Keys only in `next` are additive. `changedPaths` = every JSON Pointer whose value differs; `destructivePaths` = the subset that made it non-additive. (Consequence, intentional for v1: updating a non-empty `last_contact_date` is destructive → staged; the Relationships skill tells agents that appending a touchpoint is the auto-applied path.)

`applyMergePatch(target, patch)` — RFC 7386, returns new object, never mutates, rejects `__proto__`/`constructor`/`prototype` keys (throws `UnsafeKeyError`).

`createMergePatch(from, to)` (M3 review) — the inverse: a patch with `applyMergePatch(from, createMergePatch(from, to))` deep-equal to `to`. Removed keys → `null`, changed plain objects recurse, arrays/scalars/type changes replaced whole, unchanged keys omitted; pure. RFC 7386 cannot express a `null` *value* inside an object of `to` (null = remove), so callers needing exactness verify the round trip (HistoryService does).

`flattenSearchText(data)` — join all string leaves (and numbers) with spaces, max 20k chars.

## 4. Services

All services are classes constructed with `{ uow, packs: PackRegistry, clock, ids, appUrl }` and expose methods taking `(userId, actor, input)`. They return `Result<T, ServiceError>`:

```ts
export type ServiceError =
  | { code: "VALIDATION_FAILED"; errors: GateError[]; hint: string }
  | { code: "UNKNOWN_PACK"; packType: string; available: string[] }
  | { code: "PACK_DISABLED"; packType: string }
  | { code: "NOT_FOUND"; id: string }
  | { code: "PACK_MISMATCH"; id: string; expected: string; actual: string }
  | { code: "DUPLICATE_CANDIDATE"; candidates: { id: string; title: string }[] }
  | { code: "INVALID_STATE"; message: string } // e.g. approve a non-pending change, edit an archived record
  | { code: "CONFLICT"; message: string }
  | { code: "FORBIDDEN"; message: string }; // M3 review: the actor may never do this (agent approving)
export type Result<T, E = ServiceError> = { ok: true; value: T } | { ok: false; error: E };
```

### 4.1 RecordService

- `getSchema(userId, packType?)` → no packType: `{ packs: [{type, displayName, description, captureMode(effective base), enabled}] }`; else `{ pack_type, version, schema (JSON Schema), capture_mode, instructions (skill), identity_fields }`.
- `get(userId, id)` → record with data upcast (ADR-11) + `pendingChanges` for it.
- `search(userId, { packType?, filters?, query?, semanticQuery?, limit? })` → lexical only in v1: text = `query ?? semanticQuery` (semantic search deferred, ADR-12). Filters are shallow-validated: keys must be top-level schema keys else `VALIDATION_FAILED`.
- `upsert(userId, actor, { packType, id?, data, mode?, allowDuplicate? })`. Algorithm, all inside one `forTenant`:
  1. Resolve pack (UNKNOWN_PACK) and settings (PACK_DISABLED).
  2. **Create (no id):** gate-validate full data. Dedup (ADR-9) unless allowDuplicate. If actor is user → mode auto. Else `effectiveCaptureMode`. `auto`: insert record (+searchText), insert revision(op create, previous null). `suggest`: pre-allocate id, insert pending(create, payload=validated data).
  3. **Update (id):** load record (NOT_FOUND / PACK_MISMATCH / archived → INVALID_STATE). Then `prepareUpdate(pack, record, data)` (pure, `write-policy/prepare-update.ts`): upcast the stored data, `merged = applyMergePatch(upcast, data)`, gate-validate `merged`, and **classify `classifyUpdate(upcast, gate.data)` — the stored (upcast) data against the gate's _parsed output_, never against the raw merge** (otherwise re-sending a list that omits a defaulted key, e.g. `gift_ideas: [{ idea: "x" }]` with `purchased` defaulting to `false`, looks like an edit and is wrongly staged). An unsafe patch key becomes a `VALIDATION_FAILED` gate error (`code: "unsafe_key"`). Persist `prepared.next` (the parsed data) with `schemaVersion = pack.version`. If `!prepared.changed` → return `{status:"active", changedFields:[]}` without writing. User actor → apply. Agent: mode via `effectiveCaptureMode`; if `auto` and `!prepared.classification.additive` → `suggest` with reason `non_additive_update`. `auto`: update record + revision(op update). `suggest`: insert pending(update, payload = the _patch_ as sent, schemaVersion = pack.version).
  4. Returns `{ recordId, status: "active" | "pending", revisionId?, pendingChangeId?, changedFields: string[], receipt, url }` — `revisionId` present whenever a revision was written, so an agent can later undo _exactly this_ write.
- `archive(userId, actor, id)` → agent (any non-user kind): pending(archive, reason agent_archive); user: status archived + revision(op archive).
- `restore(userId, actor, id)` → user only; archived→active + revision(op restore).
- `patchField(userId, actor, id, fieldRef, value)` → convenience for inline edits/toggles; converts `data.a.b` into a merge patch and calls the update path.

Receipts (`formatReceipt`): ≤ 2 lines, e.g.
`Saved Relationships › Sarah Jenkins (updated: dietary_restrictions, interests).`
`Undo/view: https://app/records/<id>/history` — pending variant: `Staged for review in Pending Inbox: https://app/inbox#<pendingId>`.

### 4.2 PendingService

- `list(userId, {status?, packType?})` → pending changes enriched with `{ currentData, proposedData, diff }` where `proposedData` = payload (create) / merge(current, payload) (update) / null (archive), and `diff` = list of `{ path, before, after }`.
- `approve(userId, actor(user), id, { editedData? })` → **user only**: `actor.kind !== "user"` → `FORBIDDEN` (M3 review). Must be `pending` (INVALID_STATE). Implementation notes (M1+M2 review): re-read the target record with `records.findById` inside the same `forTenant` (never trust data captured when the pending row was created), re-merge with `prepareUpdate`, and call `pending.resolve` — it is a compare-and-set, so a concurrent second approve/reject gets `StaleStateError`, which the service maps to `INVALID_STATE`. A create approval inserts with the pre-allocated id; `IdConflictError` there means the id is taken (should never happen for server-generated ids) → map to `CONFLICT` and let the transaction roll back (Postgres has aborted it). Create: validate payload (or editedData), dedup is _not_ re-checked, insert record with the pre-allocated id + revision(create, actor agent? **No**: revision actor = `agent`, actorDetail = pending.actorDetail, because the content came from the agent; the approval itself is implied by the pending row's resolution). Update: re-merge payload onto _current_ data, validate; on failure mark `failed` with errors and return VALIDATION_FAILED. Archive: archive + revision. Then `resolve(approved)`. Any other pending changes for the same record created _before_ this one stay pending (they re-merge on approval).
- `reject(userId, id)` → `resolve(rejected)`.
- `resolve(userId, actor, id, decision: "approve" | "reject")` → exists **solely** for the app-only `resolve_pending` MCP tool (spec 04 §3.1): the only approval path that accepts a non-user (agent) actor; approves without edits (never `editedData`) through the same internal approval as `approve`. Nothing else may call it.
- `approveAll(userId, actor(user), packType?)` → user only (else FORBIDDEN); sequential approve oldest first (insertion seq), paged, capped at 1000; returns `{ results, remaining }` (see "Review fixes (M3 gate)").

### 4.3 HistoryService

- `list(userId, recordId)` → revisions newest first.
- `revert(userId, actor (user **or agent** — agents reach it via the `revert_record` MCP tool; agent reverts may be staged, see "Review fixes (M3 gate)"), { recordId, revisionId?, discardNewer? })` → revisionId defaults to the record's latest revision (`latestForRecord`, by `seq`); must belong to recordId else NOT_FOUND. **Stale-undo guard:** if revisionId is given and is _not_ the latest, return `CONFLICT` listing the newer revisions (id, operation, actor, changed fields) unless `discardNewer: true` — reverting an older revision would also wipe the later changes; target state = revision's `previousData`/`previousStatus`. If `previousData === null` (a create) → archive the record. Otherwise set data = previousData (re-validated after upcast; if invalid → VALIDATION_FAILED, nothing written) and status = previousStatus. Writes revision(op revert, revertsRevisionId). "1-click Undo" in UI = `revert(latestRevision.id)`.
- `recentActivity(userId, limit)` → recent revisions across packs, for dashboard home.

### 4.4 ViewService

- `getView(userId, packType)` → `resolveViewConfig(pack.view, override)`; returns `{ view, hasOverride, warnings }`.
- `saveOverride(userId, packType, override)` → parse `viewOverrideSchema`, resolve, lint field refs against pack (spec 01 §3 rule 3) → VALIDATION_FAILED on errors; upsert.
- `resetOverride(userId, packType)`.

### 4.5 PackSettingsService

- `list(userId)` → each pack with `{ enabled, captureMode (user ?? default), defaultCaptureMode }`; `update(userId, packType, {enabled?, captureMode?})`.

## 5. Required unit tests (domain, Vitest, InMemoryUnitOfWork)

- Gate: JSON Pointer paths for nested array errors; unknown-key "did you mean"; defaults applied; caps.
- `effectiveCaptureMode` full truth table (3 bases × 3 requested values).
- `classifyUpdate`: append-only array additive, replaced array destructive, setting empty field additive, changing scalar destructive, removing key destructive, nested objects.
- `applyMergePatch`: RFC 7386 appendix examples + unsafe keys.
- RecordService: every branch of upsert (create auto / create suggest / dedup / allowDuplicate / update additive auto / update destructive → pending / user direct / no-op update / archived target / pack mismatch / disabled pack / validation failure leaves no writes / revisionId returned).
- PendingService: approve create uses pre-allocated id; approve update re-merges on current data; approve that fails validation marks `failed`; reject; double-approve → INVALID_STATE.
- HistoryService: revert update restores data; revert create archives; revert of a revert re-applies; revert writes a revision; default target is latest by seq (two revisions in one transaction); non-latest revisionId → CONFLICT unless discardNewer.
- M3 review additions: agent revert-of-create / revert-of-restore → staged archive; agent discardNewer → staged update that yields the target on approval; refusals (archived+data, archived record); no-op revert writes nothing; `newerCount` beyond the listed cap; approve/approveAll by agents → FORBIDDEN; `pendingStatus` on every approval error class; approveAll ordering across > 200 rows and the 1000 cap; schema-drift failure of staged updates and upcast of staged creates; unknown actor kinds get agent behaviour; 300-char actor detail (InMemory + Postgres); `createMergePatch` round trips; port additions in the contract suite.
- Pack lint passes for `defaultPacks`; a deliberately broken view fails with the right issue.

## Deviations / clarifications (M1, 2026-12-06)

- **Layout**: write policy lives in `src/write-policy/` (`capture-mode.ts`, `classify-update.ts`, `merge-patch.ts`, `search-text.ts`), the gate in `src/validation/`; all re-exported from `@core/domain`.
- **Gate errors for unknown keys**: one `GateError` per unknown key, `path` pointing at the key itself (e.g. `/ingredients/0/qty`), `code: "unrecognized_keys"`, `expected: "did you mean 'quantity'?"` only when a sibling schema key is within optimal-string-alignment distance 2 (case-insensitive). Missing required fields have `received: "missing"`. `too_small`/`too_big` carry `expected` like `"> 0"` / `"array length >= 1"`. When more than 20 errors exist, the hint says so: `Fix the 20 listed fields (34 errors in total, showing the first 20) and call upsert_record again; …`.
- **`classifyUpdate`**: `changedPaths` recurse into plain objects but stop at arrays (an array that changed is reported once at its own pointer). "Empty" `{}` also covers objects whose keys are all `undefined`.
- **`applyMergePatch`** checks unsafe keys at every object depth of the patch (not inside arrays, which are opaque values) and deep-copies patch values so the result never aliases the patch.
- **`flattenSearchText`** trims each string leaf and skips booleans/null.
- **Testing API** (`@core/domain/testing`): `repoContractTests(name, makeUow)` (name first); `makeUow` runs before every test and must return an empty store. Defaults/limits are no longer adapter choices: they are pinned in §1 / `REPO_LIMITS` (M1+M2 review; `records.list` default changed 20 → 50 to match Drizzle). The in-memory adapter emulates the Drizzle scoring (word match → `0.1 + min(1, occurrences / (10 · tokens))`, substring → 0.1) and uses the same cursor format and validation. In-memory `forTenant` calls are serialized and must not be nested; repos throw if used after their callback settles.

## Review fixes (M1+M2 gate, 2026-12-06)

- **Port contract pinned** (§1 above): `REPO_LIMITS`, `clampLimit`, `SUBSTRING_MATCH_SCORE` exported from `@core/domain` (the Drizzle repos import them — one source of truth); new domain errors `InvalidCursorError` (moved from `@core/db`), `RecordNotFoundError` (moved), `StaleStateError`, `IdConflictError`. `ports.ts` doc comments changed accordingly (method signatures unchanged). Contract additions: limits of every list method (incl. 501 revisions / 201 pending rows), status defaults, score classes and exact result order (pre-chosen ascending ids make (updatedAt, id) desc deterministic even with a frozen clock), malformed/tampered cursors, identity string-only + Unicode trim, `IdConflictError` for own/foreign ids with identical messages, `resolve` CAS (`StaleStateError`, row unchanged), insertion-ordered pending changes within one transaction.
- **`prepareUpdate(pack, { data, schemaVersion }, patch)`** → `{ ok: true, previous, next, schemaVersion, classification, changed } | { ok: false, errors, hint }` (see §4.1 step 3). Tested with the gift_ideas default case (`test/write-policy.test.ts` "prepareUpdate").
- **`applyMergePatch`** now deep-copies the target too: the result shares no mutable structure with either input. `UnsafeKeyError` carries `path` (JSON Pointer of the offending key).
- **`validateRecord`**: hint/sort/cap logic factored into `gateFailure(pack, errors)` (internal) so `prepareUpdate`'s `unsafe_key` error gets the same hint.


## Deviations (M3, 2026-12-06)

Implementation: `packages/domain/src/services/` (`result.ts`, `receipt.ts`, `support.ts`, `writes.ts`, one file per service, `index.ts` with `createServices`), all re-exported from `@core/domain`. Tests: `packages/domain/test/services/*` (InMemoryUnitOfWork, local test packs) and `packages/db/test/services/*` (DrizzleUnitOfWork on PGlite as app_user with the real `defaultPacks`).

**Ports**
- **`RecordRepo.lockById(id)`** (new): same visibility as `findById` but `SELECT … FOR UPDATE` (row lock until the tenant transaction ends); InMemory behaves like `findById` (transactions are serialized). Every read-modify-write path — update / patchField, archive, restore, revert, approve — reads the record through it (asserted with a spy UoW and, on Postgres, by logging the SQL). Contract test added to `repoContractTests`. PGlite serializes transactions (single session + transaction mutex), so real blocking cannot be shown there: `test/services/services.test.ts` runs two concurrent updates (both land; second revision's `previousData` = first's `newData`) and `test/services/lock.test.ts` pins that `… for update` is issued after `set local role app_user` on every path.

**Result / errors**
- `ServiceError` additions (optional fields only): `NOT_FOUND.pendingChanges?: {id, operation}[]` — set when an id has no visible record but the tenant has pending changes targeting it (a staged create), so callers can say "still in the Pending Inbox"; `CONFLICT.newerRevisions?: RevisionSummary[]` — the stale-undo guard's list (`{ id, operation, actor, actorDetail, changedFields, createdAt }`, newest first).
- Boundary mapping (`runService`): `UnknownPackError` → UNKNOWN_PACK, `RecordNotFoundError` → NOT_FOUND, `StaleStateError` → INVALID_STATE, `IdConflictError` → CONFLICT (message "Record id is not available", no oracle), `InvalidCursorError` → VALIDATION_FAILED (`/cursor`, `invalid_cursor`), `UnsafeKeyError` → VALIDATION_FAILED (`unsafe_key`). Anything else propagates (bug/infra). Inside a transaction, expected failures that must roll back are thrown as an internal `ServiceAbort` and converted to a Result outside `forTenant`; the only failure that commits is "approval failed" (the pending row is marked `failed`).

**Write path decisions**
- **PACK_DISABLED** blocks *agent* (= every non-user actor kind) writes only: create/update/patchField, archive, revert. Users can still read, edit, archive/restore, revert and approve pending changes in a disabled pack; reads (get/search/getSchema) are never blocked (`getSchema` reports `enabled`).
- **Revisions store data at `revision.schemaVersion`**: update/revert revisions store the *upcast* previous data (`prepared.previous`) and the new data at `pack.version`; status-only revisions (archive/restore, revert-of-create) keep the record's stored version and data. Revert upcasts `previousData` from `revision.schemaVersion`, then re-validates (invalid → VALIDATION_FAILED, nothing written).
- **Revert**: target must belong to `recordId` (else NOT_FOUND with the revision id); default target = `latestForRecord`. ~~Reverting a create of an already-archived record → INVALID_STATE~~ → now a no-op (M3 review). ~~Reverts are direct for agents too~~ → superseded by "Review fixes (M3 gate)" item 1.
- **Archive**: an agent archive is idempotent (an existing pending archive for the record is returned instead of a duplicate). Archiving an archived record / restoring an active one → INVALID_STATE. `restore` by an agent → INVALID_STATE (agents undo archives with `revert`).
- **Dedup** runs only when every identity field is a non-blank string; applies to user creates too (the dashboard passes `allowDuplicate` after confirming). Not re-checked on approval.
- **Approve** order inside one transaction: find pending (NOT_FOUND / INVALID_STATE) → `lockById` target → re-merge + validate on current data → `pending.resolve` (CAS) → write record + revision. Validation failure → `resolve(failed, error)` committed, VALIDATION_FAILED returned. Update/archive target not visible to the tenant → `failed` + NOT_FOUND; target of another pack → `failed` + PACK_MISMATCH; update of an archived record → INVALID_STATE and the change stays pending. Create: an id already visible to the tenant → CONFLICT; taken by another tenant → `IdConflictError` → CONFLICT, whole transaction rolled back (pending stays pending). Approving an archive of an already archived record, or an update that is a no-op on current data, resolves `approved` without a revision.
- **`editedData`**: create → full record data; update → a merge patch that *replaces* the stored patch (applied to current data); ignored for archive.
- **Approval revisions** are attributed to the agent (`actor = "agent"`). `actorDetail` = the pending change's `actorDetail` when the approver is the dashboard (`actor.detail` null or `"dashboard"`), otherwise the approver's `actor.detail` as given (M4a passes `"<client> via:app"` for `resolve_pending`), truncated to 128 (`persistedActorDetail`, like every persisted actor detail).
- **`changedFields`** (upsert result, revision summaries) = sorted top-level keys whose values differ (`changedFields(prev, next)`, exported). For a create: every key of the parsed data. Pending `diff` recurses into plain objects, reports arrays/scalars whole, absent side = `null`; archive → `[]`.
- **Receipts** (`formatReceipt`, pure, exported): always exactly 2 lines; line 1 names pack › title (whitespace collapsed, ≤ 80 chars) and the revision id or pending change id; line 2 is the URL (`<appUrl>/records/<id>/history` after a write, `<appUrl>/inbox#<pendingId>` when staged, `<appUrl>/records/<id>` when unchanged). Times are rendered as `YYYY-MM-DD HH:MM UTC`.
- **Search**: filter keys must be top-level keys of the given pack (or of any registered pack when `packType` is absent); values must be string/number/boolean/null or arrays of those. `semanticQuery` is used only when `query` is absent.

**Additions for M4b** (not in §4): `RecordService.list(userId, { packType, status?, limit?, cursor? })`, `RecordService.countsByPack(userId)`, `PendingService.countPending(userId)`; `PackSettingsService.list` items also carry `displayName`, `description`, `icon`, `captureModeOverridden`; `HistoryService.recentActivity` items carry `recordId`, `packType`, `title`. `PendingService.reject(userId, id)` and `approveAll(userId, actor, packType?)` (approves oldest first, each in its own transaction; user only, paged + capped — see below).

**Tests**: domain services use local test packs (`test/services/setup.ts`, built from `test/fixtures/sample-pack.ts`: auto / suggest / explicit / a v2 pack with a migration) rather than `@core/packs`, because `@core/packs` depends on `@core/domain` and a reverse devDependency would make the workspace graph cyclic. The real packs are covered by the db integration suite (`@core/packs` is a devDependency of `@core/db`, no cycle).

## Review fixes (M3 gate, 2026-12-06)

Binding decisions; code: `packages/domain/src/services/`, tests: `packages/domain/test/services/*` (incl. `actor-policy.test.ts`) and `packages/db/test/services/guardrails.test.ts` (Postgres).

1. **Agent reverts never bypass "never auto-destroy" (ADR-8).** `HistoryService.revert` for `actor.kind !== "user"`, after the stale-undo guard and re-validation of the target state:
   - target state = current data and status → **no-op** (also for users): nothing written, `{ status: <current status>, no revisionId, no pendingChangeId }`, receipt `Already in that state: … (nothing written).` + `View: <record url>`.
   - latest revision (no `discardNewer` needed) and resulting status `active` → applied directly with a `revert` revision (unchanged; covers undoing an update or an archive).
   - resulting status `archived` (revert of a create, revert of a restore, or a `discardNewer` target that was archived) with **unchanged data** → stage a pending `archive` (reason `agent_archive`, idempotent like `archive`) → `{ status: "pending", pendingChangeId }`, "Staged for review … Pending Inbox" receipt, url = inbox anchor. If the data would **also** change (or the record is already archived and only the data would change) → `INVALID_STATE` ("ask the user to revert it from the record's history page"): one pending change cannot express both, and two would be approvable out of order.
   - `discardNewer` (non-latest revision) with resulting status `active` → stage a pending `update` (reason `non_additive_update`, `schemaVersion = pack.version`) whose payload is `createMergePatch(currentUpcastData, targetData)`; approval re-merges it onto the then-current data. Before staging, `prepareUpdate(current, patch).next` must deep-equal the target (RFC 7386 null limitation), else `INVALID_STATE`. If the record is **archived** (archived → active) → `INVALID_STATE` ("revert its latest change (the archive) first"): a pending update on an archived record could never be approved.
   - `RevertResult` = `{ recordId, revertedRevisionId, status: "active" | "archived" | "pending", revisionId?, pendingChangeId?, receipt, url }` — `revisionId` only when a revision was written. Users: unchanged, always direct (except the no-op). No migration: existing pending operations/reasons are reused.
2. **Only users approve.** `PendingService.approve` and `approveAll` return `{ code: "FORBIDDEN", message }` (new `ServiceError` member) unless `actor.kind === "user"`. `resolve` is the single exception, solely for the app-only `resolve_pending` tool (spec 04 §3.1): it accepts the agent actor, takes no `editedData`, and calls the same internal approval.
3. **Actor detail truncation**: `persistedActorDetail` (`MAX_ACTOR_DETAIL_LENGTH` = 128, `writes.ts`, exported) is applied to every persisted actor detail — `revisionActor` (all revisions), `stagePending` (all pending inserts) and approval revisions. A 300-char client name writes fine on Postgres (`varchar(128)`).
4. **Approval failure signalling**: approval results use `ApprovalError = ServiceError & { pendingStatus?: PendingStatus }`. On any failure the service reads the pending row back (fresh transaction) and reports its status after the attempt: `"failed"` when the approval marked it failed (VALIDATION_FAILED incl. schema drift, NOT_FOUND / PACK_MISMATCH of an invisible / foreign-pack target); `"pending"` when it is left for retry (INVALID_STATE archived target, CONFLICT — incl. the rolled-back `IdConflictError`); the terminal status when it was already resolved (INVALID_STATE). No `pendingStatus` for an unknown pending id (NOT_FOUND) or FORBIDDEN. `resolve(…, "reject")` errors carry it too.
5. **`approveAll`** pages through `pending.list({ status: "pending", packType, order: "oldest", after })` (keyset by insertion seq) and approves each change in its own transaction until none remain or `APPROVE_ALL_CAP` (1000) were attempted. Returns `{ results: { id, result }[], remaining }`; `remaining` = pending changes in scope not attempted (> 0 ⇒ truncated, call again). Changes that stay pending after a failed attempt are attempted once per call (the cursor moves past them). Port additions: `PendingChangeRepo.list` `order` + `after`; `RevisionRepo.countForRecord(recordId, afterSeq?)` — both in the contract suite.
6. **Schema drift of staged updates**: approving a pending `update` whose `schemaVersion !== pack.version` (without `editedData`) marks it `failed` with `VALIDATION_FAILED` `[{ path: "", code: "schema_version_changed", expected/received: "schema version N" }]`, hint "The pack schema changed since this change was staged; ask the agent to resubmit it …". Patches are never upcast. The Inbox (`list`) shows such an update with `proposedData: null`, `diff: []`. Staged **create** payloads are upcast in `list` (proposedData, title) and at approval.
7. **Safe actor default**: the privileged branch is always `actor.kind === "user"` (`isUser`); any other kind — present or future — gets agent behaviour (capture mode, guardrail staging, archive staging, PACK_DISABLED, no restore, staged reverts, no approve). Revisions of non-user actors are attributed `"agent"`.
8. **Stale-undo `newerCount`**: CONFLICT lists at most `MAX_NEWER_REVISIONS_LISTED` (20) newer revisions, newest first, and carries `newerCount` = the exact total (`countForRecord(recordId, target.seq)`); the message uses the total.
9. **No-op receipts**: a no-op revert writes nothing (see 1). An approval with no effective change (no revision) has receipt line 2 `View: <record url>` — never "Undo/view" — and `url` = record page.

## Changes (E2E review, 2026-12-06)

Code: `packages/domain/src/{ports.ts,services/*,validation/validate-record.ts,testing/*}`. Tests: `test/services/{pending-service,user-settings-service,history-service,record-service,actor-policy,view-settings-receipt}.test.ts`, `test/write-policy.test.ts`, `packages/packs/test/packs.test.ts` (rename hints on the real recipes pack), `packages/db/test/services/guardrails.test.ts`.

1. **In-chat approvals are opt-in (ADR-13 amendment).**
   - Ports: `UserSettings { allowChatApprovals: boolean }`, `DEFAULT_USER_SETTINGS` (`false`), `UserSettingsRepo { get(): Promise<UserSettings>; update(p: Partial<UserSettings>): Promise<UserSettings> }` (no row → defaults; partial update; returns the result), `TenantRepos.userSettings`. InMemory + Drizzle, both under `repoContractTests`.
   - `UserSettingsService` (`createServices().userSettings`): `get(userId)`, `update(userId, { allowChatApprovals? })` (non-boolean → `VALIDATION_FAILED` `/allowChatApprovals`).
   - `PendingService.resolve` (the `resolve_pending` path only) reads the setting first and returns `FORBIDDEN` with `CHAT_APPROVALS_DISABLED_MESSAGE` ("In-chat approvals are disabled; enable them in Settings or approve in the Inbox.") for **both** `approve` and `reject` while it is off; nothing is read or written, and the error carries no `pendingStatus`. `approve` / `reject` / `approveAll` (dashboard) are unaffected. This is the authoritative check; the MCP layer's tool hiding (spec 04) is defence in depth.
2. **`approvedVia` on revisions.** `RevisionEntity.approvedVia: "dashboard" | "chat" | null`; `RevisionRepo.insert` takes `RevisionInsert` (`approvedVia` optional → null). Approval revisions set it: `approve` / `approveAll` → `"dashboard"`, `resolve` → `"chat"`; every direct write → `null`. Attribution is otherwise unchanged (§4.2 / M3 deviations: actor `agent`, client name or `"<client> via:app"`). `RevisionSummary` (get / activity / CONFLICT lists) carries `approvedVia` too.
3. **Revert context.** `RevisionSummary.reverted?` / `RevisionView.reverted?` = `{ id, operation, createdAt }` of the revision a `revert` revision undid (looked up in the page, else by id — `revertedRefs`); `reverted.operation === "revert"` means the revert was a **redo**. Used by the dashboard wording ("undid the update from …" vs "redid the change undone …") and the MCP `reverted_revision` field.
4. **Revert receipt** (`kind: "reverted"`): line 1 is `Undid the <op> of <Pack › Title> from <YYYY-MM-DD HH:MM UTC>[ (now archived)] (revision <new id>). To redo, call revert_record with revision_id <new id>.` — or, when the undone revision was itself a revert, `Redid <Pack › Title>: undid the undo from <time> …`; line 2 is `History: <history url>`. The new revision id is the redo handle (reverting it re-applies what was undone).
5. **CONFLICT message is neutral.** The stale-undo guard's message is now `Revision <id> is not the latest change: N newer revision(s) would also be undone.` — no instructions and no parameter names; each surface adds its own "how to proceed" (MCP: `discard_newer`, dashboard: confirm dialog). Previously it mixed `discardNewer (discard_newer)`.
6. **Create noise.** `isEmptyValue(v)` (exported): `undefined`, `null`, blank string, `false`, `[]`, `{}` or an object of only empty values. For a create (`previous === null`), `changedFields(null, data)` lists only keys with a non-empty value, and `diffData(null, data)` skips empty values at every depth — so a create's receipt, `upsert` result `changedFields`, revision summaries and the Inbox diff list what was filled in, not the gate's defaults (`tags: []`, `done: false`, …), and a create diff never has an empty "after" (the UI no longer says "removed" there; it says "empty" when both sides are empty). Updates are unchanged (clearing a field is still reported). Supersedes "For a create: every key of the parsed data" in Deviations (M3).
7. **Validation Gate rename hints.** When one object has unknown keys **and** missing required keys, `findRenames(issues)` pairs them: (1) the unknown key's edit-distance (≤ 2) suggestion is a missing key; (2) by value type — an unknown key and a missing key pair when each is the other's only type-compatible counterpart (JSON type of the sent value vs. Zod's `expected`); (3) exactly one unknown and one missing key remain. Ambiguous cases get no hint. A pair rewrites the unknown key's `expected` to `did you mean '<to>' instead of '<from>'?`, appends ` Did you send it as '<from>'?` to the missing key's message, and appends ` Likely renamed: '<from>' → '<to>', ….` to the hint. Recipes: `name`→`title`, `steps`→`instructions` (type pairing), `ingredients[0].name`→`item` (single candidate), `itm`→`item` (spelling).

## Clarification (2026-12-07): reverting the creating revision

A design review flagged "Revert to before this" on a record's first revision. The service behaviour is unchanged and stays as §4.3 / ADR-6 / ADR-8 define it: reverting a `create` archives the record (never deletes; staged as a pending archive for agents; a no-op if already archived). It is not refused, because conversational undo (`revert_record` right after a create) and the record page's Undo depend on it, and it is covered by `history-service.test.ts`. Only the history page stopped offering it under that label (spec 05, same date).


## Addition (2026-12-07): reading every active record of a pack

From the Relationships follow-ups change (spec 01, same date). Before this, the pack page's sections and Home's highlights read one `list` page of 100 records, so a follow-up on person 101 was silently missing.

- **Port:** `RecordRepo.listActive({ packType, limit? }) => { items, truncated }`. It returns the tenant's own active records of one pack, newest first (`updatedAt desc, id desc`), up to `limit` (default and maximum `REPO_LIMITS.activeRecords` = 5000). It fetches `limit + 1` rows to set `truncated`. The Postgres repo and `InMemoryUnitOfWork` implement it, and the shared repo contract tests it (tenant-only, active-only, order, truncation). RLS is covered by the db test (`rls.test.ts`).
- **Service:** `RecordService.listActive(userId, packType)` → `Result<{ items: RecordSummary[]; truncated }>` inside one `forTenant`. Data is upcast as in `list`; it returns `UNKNOWN_PACK` for an unregistered pack. The limit is a safety bound for a personal app, not paging. Rationale: grouping by "what needs attention" is only honest over all records, and 5000 summaries of a single user's pack is a small read. Paging grouped sections would hide the very items the sections exist to surface.
- **No new write rule for follow-ups.** Appending to `follow_ups` keeps every earlier item, so `classifyUpdate` sees it as additive and an agent in `auto` mode saves it. Changing an existing item, including setting `done: true`, does not keep the earlier item unchanged, so the agent's change is staged as `non_additive_update`. A user tick (`patchField` with the whole array) is direct. Covered in `packages/db/test/services/services.test.ts`.

## Addition (2026-12-08): post-commit hook, system actor, link previews (spec 08)

- **`ServiceDeps.onRecordWritten(userId, recordId)`**: when set, `createServices` wraps the UnitOfWork (`notifyingUnitOfWork`) so the listener runs once per record inserted or updated, **after** the tenant transaction commits, for every path (upsert, patch, approve, revert, archive/restore, Storage → Remove). Rolled-back and staged (pending) writes never notify. Listener errors go to `onListenerError` and never fail the write.
- **System actor.** `RevisionActorKind = "agent" | "user" | "system"`. Only the server uses `system` (`LINK_PREVIEW_SYSTEM_ACTOR`, detail `link-preview`); no tool, action or input schema accepts it.
- **Policy: agents and photos.** Agents still cannot set, change or remove a photo (spec 07 D5; the write gate rejects it). Separately, **the server** may set a photo when a record with a source link has none: `LinkPreviewService` downloads the image the page declares, passes it through `MediaService.upload` (validation, re-encode, metadata strip, three sizes, quota, rate limit) and writes it with `prepareUpdate` + `replaceData` under the record lock, attributed to the system actor. It never replaces a photo, remembers a removal (declined), and skips quietly when the quota is full. The write that set the link is never delayed or failed by any of this.
- `LinkPreviewService` (`get`, `syncAfterWrite`, `refresh`) holds every preview rule; `refresh` accepts only the user actor (`FORBIDDEN` otherwise), with a 30 s cooldown per link (`RATE_LIMITED`).

## Addition (2026-12-08): read-only access (spec 09)

`ServiceDeps.access?: "read-write" | "read-only"` (default read-write). `createServices`, `createMediaService` and `createLinkPreviewService` with `access: "read-only"` wrap every service in `readOnlyService` (only the methods in `READ_SERVICE_METHODS` / `MEDIA_READ_METHODS` / `LINK_PREVIEW_READ_METHODS` run; any other method, including one added later, resolves to `err(READ_ONLY_DEMO)` without touching the UoW) and give them `readOnlyUnitOfWork(uow)`, whose repos expose only `READ_REPO_METHODS` (any other call throws `ReadOnlyError`, mapped by `toServiceError` to `READ_ONLY_DEMO`). No post-commit listener is installed for read-only services. New `ServiceError` member `ReadOnlyRefusal { code: "READ_ONLY_DEMO"; message }`, also part of `MediaError`. Entry rules for the demo live in `DemoAccessService` behind `DemoSessionPort` (`packages/domain/src/demo/`).
