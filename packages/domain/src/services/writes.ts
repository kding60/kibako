// State-changing primitives shared by the services. Each writes the record change AND its revision
// through the same TenantRepos (one transaction), so a state change without a revision is impossible.
import type { PackDefinition } from "../packs/types.ts";
import type {
  Actor,
  ApprovedVia,
  JsonObject,
  PendingChangeEntity,
  PendingReason,
  RecordEntity,
  RecordStatus,
  RevisionActorKind,
  RevisionEntity,
  TenantRepos,
} from "../ports.ts";
import { flattenSearchText } from "../write-policy/search-text.ts";
import { syncMediaRefs } from "./media-refs.ts";
import { syncRecordLinks } from "./record-links.ts";

/** Column width of `actor_detail` (revisions and pending changes). */
export const MAX_ACTOR_DETAIL_LENGTH = 128;

/**
 * The ONE place an actor detail (an MCP client name chosen by the client, "dashboard", …) is
 * shaped for persistence: truncated to `MAX_ACTOR_DETAIL_LENGTH` so an over-long client name can
 * never make a write fail. Every revision and pending insert goes through this.
 */
export function persistedActorDetail(detail: string | null | undefined): string | null {
  if (detail === null || detail === undefined) return null;
  return detail.length > MAX_ACTOR_DETAIL_LENGTH ? detail.slice(0, MAX_ACTOR_DETAIL_LENGTH) : detail;
}

/** Who a revision is attributed to. */
export interface RevisionActor {
  actor: RevisionActorKind;
  actorDetail: string | null;
  /** Set only on revisions written by approving a pending change (see `RevisionEntity.approvedVia`). */
  approvedVia?: ApprovedVia | null;
}

/** The server's own changes (spec 08 L6): never reachable through a service's `actor` argument. */
export const LINK_PREVIEW_SYSTEM_ACTOR: Readonly<RevisionActor> = Object.freeze({
  actor: "system",
  actorDetail: "link-preview",
});

export function revisionActor(actor: Actor): RevisionActor {
  return { actor: actor.kind === "user" ? "user" : "agent", actorDetail: persistedActorDetail(actor.detail) };
}

/** Insert a pending change (the actor detail is truncated via `persistedActorDetail`). */
export function stagePending(
  repos: TenantRepos,
  actor: Actor,
  p: {
    packType: string;
    recordId: string;
    operation: PendingChangeEntity["operation"];
    payload: JsonObject | null;
    schemaVersion: number;
    reason: PendingReason;
  },
): Promise<PendingChangeEntity> {
  return repos.pending.insert({ ...p, actorDetail: persistedActorDetail(actor.detail) });
}

/**
 * Stage an archive of `record` (reason agent_archive). Idempotent: an archive already waiting for
 * the record is returned instead of a duplicate.
 */
export async function stageArchive(
  repos: TenantRepos,
  actor: Actor,
  record: RecordEntity,
  schemaVersion: number,
): Promise<PendingChangeEntity> {
  const existing = (await repos.pending.listPendingForRecord(record.id)).find(
    (p) => p.operation === "archive",
  );
  return (
    existing ??
    stagePending(repos, actor, {
      packType: record.packType,
      recordId: record.id,
      operation: "archive",
      payload: null,
      schemaVersion,
      reason: "agent_archive",
    })
  );
}

/**
 * Insert a new active record (optionally with a pre-allocated id) + its `create` revision, and attach
 * the uploads its photos reference (spec 07 §4.2; aborts with VALIDATION_FAILED on a bad reference)
 * and index its links to other records (record-links.ts).
 * `at`: the domain clock's now.
 */
export async function createRecord(
  repos: TenantRepos,
  pack: PackDefinition,
  input: { id: string; data: JsonObject },
  by: RevisionActor,
  at: Date,
): Promise<{ record: RecordEntity; revision: RevisionEntity }> {
  const record = await repos.records.insert({
    id: input.id,
    packType: pack.type,
    schemaVersion: pack.version,
    data: input.data,
    searchText: flattenSearchText(input.data),
  });
  const revision = await repos.revisions.insert({
    recordId: record.id,
    packType: pack.type,
    operation: "create",
    schemaVersion: pack.version,
    previousData: null,
    newData: input.data,
    previousStatus: null,
    newStatus: "active",
    ...by,
    revertsRevisionId: null,
  });
  await syncMediaRefs(repos, record.id, null, input.data, at);
  await syncRecordLinks(repos, record.id, input.data, at, true);
  return { record, revision };
}

/**
 * Replace a record's data (persisted at `pack.version`) and optionally its status, + revision.
 * `previous` must be the record's data upcast to `pack.version`, so previousData and newData of the
 * revision share the revision's schemaVersion. Media references are synced (spec 07 §4.2): new
 * uploads attached, dropped ones held for undo. The `record_links` index follows `next`.
 */
export async function replaceData(
  repos: TenantRepos,
  pack: PackDefinition,
  record: RecordEntity,
  change: {
    previous: JsonObject;
    next: JsonObject;
    status?: RecordStatus;
    operation: "update" | "revert";
    revertsRevisionId?: string;
  },
  by: RevisionActor,
  at: Date,
): Promise<{ record: RecordEntity; revision: RevisionEntity }> {
  await syncMediaRefs(repos, record.id, change.previous, change.next, at);
  const status = change.status ?? record.status;
  const updated = await repos.records.update(record.id, {
    data: change.next,
    schemaVersion: pack.version,
    searchText: flattenSearchText(change.next),
    ...(status === record.status ? {} : { status }),
  });
  const revision = await repos.revisions.insert({
    recordId: record.id,
    packType: record.packType,
    operation: change.operation,
    schemaVersion: pack.version,
    previousData: change.previous,
    newData: change.next,
    previousStatus: record.status,
    newStatus: status,
    ...by,
    revertsRevisionId: change.revertsRevisionId ?? null,
  });
  await syncRecordLinks(repos, record.id, change.next, at);
  return { record: updated, revision };
}

/** Status-only change (data untouched, so the revision keeps the record's stored schemaVersion). */
export async function changeStatus(
  repos: TenantRepos,
  record: RecordEntity,
  status: RecordStatus,
  operation: "archive" | "restore" | "revert",
  by: RevisionActor,
  revertsRevisionId: string | null = null,
): Promise<{ record: RecordEntity; revision: RevisionEntity }> {
  const updated = await repos.records.update(record.id, { status });
  const revision = await repos.revisions.insert({
    recordId: record.id,
    packType: record.packType,
    operation,
    schemaVersion: record.schemaVersion,
    previousData: record.data,
    newData: record.data,
    previousStatus: record.status,
    newStatus: status,
    ...by,
    revertsRevisionId,
  });
  return { record: updated, revision };
}
