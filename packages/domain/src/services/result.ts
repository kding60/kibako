// Service result types (spec 03 §4). Expected failures are values; exceptions are bugs/infra only.
import type { ApprovedVia, PendingOp, PendingStatus, RevisionActorKind, RevisionOp } from "../ports.ts";
import type { GateError } from "../validation/validate-record.ts";

/** Compact revision view used in `get().recentRevisions`, history lists and CONFLICT details. */
export interface RevisionSummary {
  id: string;
  operation: RevisionOp;
  actor: RevisionActorKind;
  actorDetail: string | null;
  /** Top-level data keys that differ between previousData and newData (see `changedFields`). */
  changedFields: string[];
  /** Set when this revision was written by approving a pending change (dashboard Inbox or chat card). */
  approvedVia: ApprovedVia | null;
  /**
   * For `revert` revisions (when resolvable): the revision it undid. `operation === "revert"` means
   * this revision is a REDO (it undid an undo). Absent for other operations.
   */
  reverted?: RevertedRef;
  createdAt: Date;
}

/** The revision a `revert` revision undid. */
export interface RevertedRef {
  id: string;
  operation: RevisionOp;
  createdAt: Date;
}

export type ServiceError =
  | { code: "VALIDATION_FAILED"; errors: GateError[]; hint: string }
  | { code: "UNKNOWN_PACK"; packType: string; available: string[] }
  | { code: "PACK_DISABLED"; packType: string }
  /**
   * `pendingChanges` (addition, M3): set when the id has no visible record but this tenant has
   * pending changes targeting it — typically a staged create awaiting approval in the Pending Inbox.
   */
  | { code: "NOT_FOUND"; id: string; pendingChanges?: { id: string; operation: PendingOp }[] }
  | { code: "PACK_MISMATCH"; id: string; expected: string; actual: string }
  | { code: "DUPLICATE_CANDIDATE"; candidates: { id: string; title: string }[] }
  /** e.g. approve a non-pending change, edit an archived record. */
  | { code: "INVALID_STATE"; message: string }
  /**
   * `newerRevisions` (addition, M3): the stale-undo guard of HistoryService.revert lists them, newest
   * first, capped at `MAX_NEWER_REVISIONS_LISTED`; `newerCount` is the real total (may exceed the list).
   */
  | { code: "CONFLICT"; message: string; newerRevisions?: RevisionSummary[]; newerCount?: number }
  /** The actor may not do this at all (e.g. an agent approving pending changes). Addition, M3 review. */
  | { code: "FORBIDDEN"; message: string }
  /** The principal is read-only (the public demo, spec 09 D5). Nothing was changed. */
  | ReadOnlyRefusal;

/** Spec 09 D5: the one refusal every write path returns for a read-only principal. */
export interface ReadOnlyRefusal {
  code: "READ_ONLY_DEMO";
  message: string;
}

/** The copy the dashboard shows for `READ_ONLY_DEMO`. */
export const READ_ONLY_DEMO_MESSAGE = "This is a demo — sign up to make your own Kibako.";

export function readOnlyRefusal(): ReadOnlyRefusal {
  return { code: "READ_ONLY_DEMO", message: READ_ONLY_DEMO_MESSAGE };
}

/**
 * Error of an approval (`approve` / `resolve` / `approveAll` items). `pendingStatus` = the pending
 * change's status AFTER the failed attempt, read back from the database: `"failed"` when the
 * approval marked it failed (VALIDATION_FAILED, NOT_FOUND / PACK_MISMATCH of an invisible target),
 * `"pending"` when it is left for a later retry (INVALID_STATE archived target, CONFLICT), the
 * terminal status when it was already resolved (INVALID_STATE). Absent when there is no such pending
 * change for this tenant (NOT_FOUND of the pending id) and for FORBIDDEN.
 */
export type ApprovalError = ServiceError & { pendingStatus?: PendingStatus };

export type ServiceErrorCode = ServiceError["code"];

export type Result<T, E = ServiceError> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

export function err<E = ServiceError>(error: E): { ok: false; error: E } {
  return { ok: false, error };
}
