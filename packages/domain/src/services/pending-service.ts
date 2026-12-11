// PendingService (spec 03 §4.2): the Pending Inbox — list (with diffs), approve, reject, resolve.
import { isPlainObject } from "../json.ts";
import type { PackDefinition } from "../packs/types.ts";
import { upcast } from "../packs/upcast.ts";
import {
  type Actor,
  type ApprovedVia,
  type JsonObject,
  type PendingChangeEntity,
  type PendingStatus,
  REPO_LIMITS,
  type RecordEntity,
  type TenantRepos,
} from "../ports.ts";
import { validateRecord } from "../validation/validate-record.ts";
import { applyMergePatch } from "../write-policy/merge-patch.ts";
import { prepareUpdate } from "../write-policy/prepare-update.ts";
import { formatReceipt } from "./receipt.ts";
import { type ApprovalError, err, ok, type Result, type ServiceError } from "./result.ts";
import {
  type DiffEntry,
  diffData,
  fail,
  isUser,
  makeUrls,
  readData,
  requirePack,
  runService,
  type ServiceDeps,
  titleOf,
  type Urls,
  validationFailed,
} from "./support.ts";
import {
  changeStatus,
  createRecord,
  persistedActorDetail,
  type RevisionActor,
  replaceData,
} from "./writes.ts";

export interface PendingChangeView extends PendingChangeEntity {
  title: string;
  /** The target record's current data (upcast), `null` for a create or a record that is gone. */
  currentData: JsonObject | null;
  /**
   * create: the payload; update: merge(current, payload) as it would be saved now (gate-parsed when
   * valid, else the raw merge; `null` if the record is gone or the patch is unusable); archive: null.
   */
  proposedData: JsonObject | null;
  diff: DiffEntry[];
}

export interface ResolveResult {
  pendingChangeId: string;
  status: "approved" | "rejected";
  recordId: string;
  /** Present when the approval wrote a revision. */
  revisionId?: string;
  receipt: string;
  url: string;
}

export interface ApproveOptions {
  /**
   * "Edit & approve". create: the full record data to save instead of the payload.
   * update: a merge patch applied to the current data INSTEAD of the stored patch.
   * Ignored for archive.
   */
  editedData?: JsonObject;
}

const APPROVE_HINT =
  "The proposed change is invalid against the current record; edit it and approve again, or reject it.";

const SCHEMA_DRIFT_HINT =
  "The pack schema changed since this change was staged; ask the agent to resubmit it against the current schema (get_schema).";

/** Upper bound of changes one `approveAll` call processes; the rest is reported as `remaining`. */
export const APPROVE_ALL_CAP = 1000;

export interface ApproveAllResult {
  /** Oldest first (pending insertion order). */
  results: { id: string; result: Result<ResolveResult, ApprovalError> }[];
  /** Pending changes in scope that were NOT attempted because the cap was reached (0 = done). */
  remaining: number;
}

/**
 * The approval revision is attributed to the agent whose content it is (spec 03 §4.2), and records
 * HOW it was approved (`approvedVia`): "dashboard" for the user's Inbox (`approve` / `approveAll`),
 * "chat" for the MCP Apps card (`resolve`).
 */
function approvalActor(pending: PendingChangeEntity, approver: Actor, via: ApprovedVia): RevisionActor {
  // Dashboard approvals keep the agent's client name. Other resolvers (e.g. the MCP Apps card,
  // actor detail "<client> via:app") are recorded as given, so the resolution path is auditable.
  const detail =
    approver.detail === null || approver.detail === "dashboard" ? pending.actorDetail : approver.detail;
  return { actor: "agent", actorDetail: persistedActorDetail(detail), approvedVia: via };
}

/** FORBIDDEN text of `resolve` while the user has not opted in to in-chat approvals. */
export const CHAT_APPROVALS_DISABLED_MESSAGE =
  "In-chat approvals are disabled; enable them in Settings or approve in Suggestions.";

function forbidden(what: string): { ok: false; error: ApprovalError } {
  return err({
    code: "FORBIDDEN",
    message: `Only the user can ${what} (in Suggestions, in the dashboard); agents cannot approve their own changes.`,
  });
}

export class PendingService {
  private readonly urls: Urls;

  constructor(private readonly deps: ServiceDeps) {
    this.urls = makeUrls(deps.appUrl);
  }

  private run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    return runService(this.deps.packs, fn);
  }

  /** Newest first. `status` undefined → every status (the Inbox passes "pending"). */
  list(
    userId: string,
    input: { status?: PendingStatus; packType?: string; limit?: number } = {},
  ): Promise<Result<{ items: PendingChangeView[] }>> {
    return this.run(async () => {
      if (input.packType !== undefined) requirePack(this.deps.packs, input.packType);
      return this.deps.uow.forTenant(userId, async (repos) => {
        const rows = await repos.pending.list(input);
        const items: PendingChangeView[] = [];
        for (const p of rows) items.push(await this.enrich(repos, p));
        return ok({ items });
      });
    });
  }

  countPending(userId: string): Promise<Result<number>> {
    return this.run(async () => ok(await this.deps.uow.forTenant(userId, (r) => r.pending.countPending())));
  }

  /**
   * Apply a pending change — USER ONLY (`actor.kind === "user"`, else FORBIDDEN): an agent must never
   * approve its own suggestions. All in one transaction: re-read the target with `lockById`,
   * re-merge / re-validate against the CURRENT data, compare-and-set the pending row, then write
   * record + revision. Validation failure → the change is marked `failed` (committed) and
   * VALIDATION_FAILED is returned. A second approve/reject of the same change → INVALID_STATE.
   * Errors carry `pendingStatus` (see `ApprovalError`).
   */
  approve(
    userId: string,
    actor: Actor,
    id: string,
    options: ApproveOptions = {},
  ): Promise<Result<ResolveResult, ApprovalError>> {
    if (!isUser(actor)) return Promise.resolve(forbidden("approve pending changes"));
    return this.approveInternal(userId, actor, id, options.editedData, "dashboard");
  }

  /** Discard a pending change (nothing is written to the record). */
  reject(userId: string, id: string): Promise<Result<ResolveResult>> {
    return this.run(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const pending = await repos.pending.findById(id);
        if (!pending) return fail({ code: "NOT_FOUND", id });
        assertPending(pending);
        await repos.pending.resolve(id, "rejected");
        const pack = this.deps.packs.get(pending.packType);
        const record = await repos.records.findById(pending.recordId);
        const url = this.urls.suggestions(id);
        return ok({
          pendingChangeId: id,
          status: "rejected" as const,
          recordId: pending.recordId,
          receipt: formatReceipt({
            kind: "rejected",
            pack: pack?.displayName ?? pending.packType,
            title: titleOf(pack, record?.data ?? pending.payload, pending.recordId),
            operation: pending.operation,
            pendingChangeId: id,
            url,
          }),
          url,
        });
      }),
    );
  }

  /**
   * EXISTS SOLELY FOR THE APP-ONLY `resolve_pending` MCP TOOL (spec 04 §3.1): the MCP Apps preview
   * card's Approve/Reject buttons. It is the only approval path that accepts a non-user actor (the
   * tool's actor is the MCP agent, detail "<client> via:app", recorded as given on the revision).
   * Safety rests on the host enforcing app-only visibility of that tool (accepted residual risk).
   * Approves WITHOUT edits (no `editedData`, ever). Never call it from anywhere else: the dashboard
   * uses `approve` / `reject`. Errors carry `pendingStatus` (see `ApprovalError`), so the tool can
   * report `status: "failed"`.
   *
   * OPT-IN (E2E review, ADR-13): the server cannot verify that a card button — not the model or a
   * script — made the call, so unless the user enabled `allowChatApprovals` in Settings, both
   * decisions return FORBIDDEN and nothing is touched. This check is authoritative; the MCP layer
   * additionally hides the tool while the setting is off.
   */
  async resolve(
    userId: string,
    actor: Actor,
    id: string,
    decision: "approve" | "reject",
  ): Promise<Result<ResolveResult, ApprovalError>> {
    const settings = await this.run(async () =>
      ok(await this.deps.uow.forTenant(userId, (r) => r.userSettings.get())),
    );
    if (!settings.ok) return settings;
    if (!settings.value.allowChatApprovals) {
      return err({ code: "FORBIDDEN", message: CHAT_APPROVALS_DISABLED_MESSAGE });
    }
    return decision === "approve"
      ? this.approveInternal(userId, actor, id, undefined, "chat")
      : this.withPendingStatus(userId, id, this.reject(userId, id));
  }

  /**
   * USER ONLY (else FORBIDDEN). Approve every pending change (optionally of one pack) oldest first
   * (insertion order, so later patches re-merge on earlier ones), each in its own transaction,
   * paging through the inbox until none remain or `APPROVE_ALL_CAP` changes were attempted.
   * `remaining` > 0 means the cap truncated the run (call again).
   */
  async approveAll(userId: string, actor: Actor, packType?: string): Promise<Result<ApproveAllResult>> {
    if (!isUser(actor)) return forbidden("approve pending changes");
    if (packType !== undefined) {
      const known = await this.run(async () => ok(requirePack(this.deps.packs, packType)));
      if (!known.ok) return known;
    }
    const page = (after: string | undefined, limit: number) =>
      this.deps.uow.forTenant(userId, (r) =>
        r.pending.list({ status: "pending", packType, order: "oldest", after, limit }),
      );
    const results: ApproveAllResult["results"] = [];
    let after: string | undefined;
    while (results.length < APPROVE_ALL_CAP) {
      const rows = await page(after, Math.min(REPO_LIMITS.pendingList.max, APPROVE_ALL_CAP - results.length));
      if (rows.length === 0) break;
      for (const p of rows) {
        results.push({
          id: p.id,
          result: await this.approveInternal(userId, actor, p.id, undefined, "dashboard"),
        });
        after = p.id;
      }
    }
    // Count what the cap left untouched (keyset after the last attempted change).
    let remaining = 0;
    if (results.length >= APPROVE_ALL_CAP) {
      for (;;) {
        const rows = await page(after, REPO_LIMITS.pendingList.max);
        remaining += rows.length;
        if (rows.length < REPO_LIMITS.pendingList.max) break;
        after = rows[rows.length - 1]?.id;
      }
    }
    return ok({ results, remaining });
  }

  // ---------------------------------------------------------------- internals

  /** The approval itself, without the actor check (callers: `approve` (user only), `resolve`, `approveAll`). */
  private approveInternal(
    userId: string,
    actor: Actor,
    id: string,
    editedData: JsonObject | undefined,
    via: ApprovedVia,
  ): Promise<Result<ResolveResult, ApprovalError>> {
    const attempt = this.run(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const pending = await repos.pending.findById(id);
        if (!pending) return fail({ code: "NOT_FOUND", id });
        assertPending(pending);
        const pack = requirePack(this.deps.packs, pending.packType);
        const by = approvalActor(pending, actor, via);
        switch (pending.operation) {
          case "create":
            return this.approveCreate(repos, pack, pending, by, editedData);
          case "update":
            return this.approveUpdate(repos, pack, pending, by, editedData);
          case "archive":
            return this.approveArchive(repos, pack, pending, by);
        }
      }),
    );
    return this.withPendingStatus(userId, id, attempt);
  }

  /**
   * On failure, annotate the error with the pending change's status as committed AFTER the attempt
   * (read back in a fresh transaction, so a rolled-back attempt reports "pending" and a committed
   * `failed` reports "failed"). No row for this tenant → no `pendingStatus`.
   */
  private async withPendingStatus(
    userId: string,
    id: string,
    attempt: Promise<Result<ResolveResult>>,
  ): Promise<Result<ResolveResult, ApprovalError>> {
    const result = await attempt;
    if (result.ok) return result;
    const status = await this.run(async () =>
      ok(await this.deps.uow.forTenant(userId, async (r) => (await r.pending.findById(id))?.status)),
    );
    const pendingStatus = status.ok ? status.value : undefined;
    return pendingStatus === undefined ? result : err({ ...result.error, pendingStatus });
  }

  private async approveCreate(
    repos: TenantRepos,
    pack: PackDefinition,
    pending: PendingChangeEntity,
    by: RevisionActor,
    editedData: JsonObject | undefined,
  ): Promise<Result<ResolveResult>> {
    const source =
      editedData ?? (upcast(pack, pending.payload ?? {}, pending.schemaVersion).data as JsonObject);
    const gate = validateRecord(pack, source);
    if (!gate.ok) return this.markFailed(repos, pending, validationFailed(gate.errors, APPROVE_HINT));
    // The id was pre-allocated by the server; if it is visibly ours already, refuse without touching
    // it. If another tenant holds it, the insert below throws IdConflictError → CONFLICT, rolled back.
    if (await repos.records.lockById(pending.recordId)) {
      return fail({ code: "CONFLICT", message: `Record id ${pending.recordId} is already in use.` });
    }
    await repos.pending.resolve(pending.id, "approved"); // CAS first: a concurrent resolver loses here
    // Dedup is deliberately not re-checked on approval (spec 03 §4.2).
    const { revision } = await createRecord(
      repos,
      pack,
      { id: pending.recordId, data: gate.data },
      by,
      this.deps.clock.now(),
    );
    return ok(this.approved(pack, pending, gate.data, revision.id));
  }

  private async approveUpdate(
    repos: TenantRepos,
    pack: PackDefinition,
    pending: PendingChangeEntity,
    by: RevisionActor,
    editedData: JsonObject | undefined,
  ): Promise<Result<ResolveResult>> {
    const record = await this.lockTarget(repos, pack, pending);
    if (!record.ok) return record;
    const current = record.value;
    if (editedData === undefined && pending.schemaVersion !== pack.version) {
      // A merge patch written against an older schema cannot be upcast safely: fail it clearly.
      return this.markFailed(repos, pending, schemaDrift(pending, pack));
    }
    const patch = editedData ?? pending.payload ?? {};
    const prepared = prepareUpdate(pack, current, patch);
    if (!prepared.ok) {
      return this.markFailed(repos, pending, validationFailed(prepared.errors, APPROVE_HINT));
    }
    await repos.pending.resolve(pending.id, "approved");
    if (!prepared.changed) return ok(this.approved(pack, pending, prepared.next, undefined));
    const { revision } = await replaceData(
      repos,
      pack,
      current,
      { previous: prepared.previous, next: prepared.next, operation: "update" },
      by,
      this.deps.clock.now(),
    );
    return ok(this.approved(pack, pending, prepared.next, revision.id));
  }

  private async approveArchive(
    repos: TenantRepos,
    pack: PackDefinition,
    pending: PendingChangeEntity,
    by: RevisionActor,
  ): Promise<Result<ResolveResult>> {
    const record = await this.lockTarget(repos, pack, pending, { allowArchived: true });
    if (!record.ok) return record;
    await repos.pending.resolve(pending.id, "approved");
    if (record.value.status === "archived") {
      return ok(this.approved(pack, pending, record.value.data, undefined)); // already archived: no-op
    }
    const { revision } = await changeStatus(repos, record.value, "archived", "archive", by);
    return ok(this.approved(pack, pending, record.value.data, revision.id));
  }

  /**
   * Re-read the target inside this transaction — never trust `pending.recordId` blindly. Not visible
   * to this tenant (gone, or someone else's id) → mark failed + NOT_FOUND. Wrong pack → failed +
   * PACK_MISMATCH. Archived (update) → INVALID_STATE, left pending (restore it, then approve).
   */
  private async lockTarget(
    repos: TenantRepos,
    pack: PackDefinition,
    pending: PendingChangeEntity,
    opts: { allowArchived?: boolean } = {},
  ): Promise<Result<RecordEntity>> {
    const record = await repos.records.lockById(pending.recordId);
    if (!record) return this.markFailed(repos, pending, { code: "NOT_FOUND", id: pending.recordId });
    if (record.packType !== pack.type) {
      return this.markFailed(repos, pending, {
        code: "PACK_MISMATCH",
        id: record.id,
        expected: pack.type,
        actual: record.packType,
      });
    }
    if (record.status === "archived" && !opts.allowArchived) {
      return fail({
        code: "INVALID_STATE",
        message: `Record ${record.id} is archived; restore it before approving this change.`,
      });
    }
    return ok(record);
  }

  /** Commit the pending row as `failed` (with the reason) and return the error. */
  private async markFailed(
    repos: TenantRepos,
    pending: PendingChangeEntity,
    error: ServiceError,
  ): Promise<{ ok: false; error: ServiceError }> {
    await repos.pending.resolve(pending.id, "failed", error);
    return err(error);
  }

  private approved(
    pack: PackDefinition,
    pending: PendingChangeEntity,
    data: JsonObject,
    revisionId: string | undefined,
  ): ResolveResult {
    const url =
      revisionId === undefined ? this.urls.record(pending.recordId) : this.urls.history(pending.recordId);
    return {
      pendingChangeId: pending.id,
      status: "approved",
      recordId: pending.recordId,
      ...(revisionId === undefined ? {} : { revisionId }),
      receipt: formatReceipt({
        kind: "approved",
        pack: pack.displayName,
        title: titleOf(pack, data, pending.recordId),
        operation: pending.operation,
        pendingChangeId: pending.id,
        ...(revisionId === undefined ? {} : { revisionId }),
        url,
      }),
      url,
    };
  }

  private async enrich(repos: TenantRepos, p: PendingChangeEntity): Promise<PendingChangeView> {
    const pack = this.deps.packs.get(p.packType);
    const record = p.operation === "create" ? null : await repos.records.findById(p.recordId);
    const visible = record && record.packType === p.packType ? record : null;
    const currentData = visible && pack ? readData(pack, visible) : (visible?.data ?? null);
    let proposedData: JsonObject | null = null;
    if (p.operation === "create") {
      // Upcast like the approval does, so the Inbox shows what would actually be saved.
      proposedData =
        pack && p.payload ? (upcast(pack, p.payload, p.schemaVersion).data as JsonObject) : p.payload;
    } else if (p.operation === "update" && pack && p.schemaVersion !== pack.version) {
      proposedData = null; // schema drift: approval will fail this change (see approveUpdate)
    } else if (p.operation === "update" && currentData && pack && p.payload) {
      const prepared = prepareUpdate(pack, { data: currentData, schemaVersion: pack.version }, p.payload);
      proposedData = prepared.ok ? prepared.next : rawMerge(currentData, p.payload);
    }
    return {
      ...p,
      title: titleOf(pack, currentData ?? proposedData ?? p.payload, p.recordId),
      currentData,
      proposedData,
      // No proposal to compare (schema drift, unusable patch, gone record) → no diff rather than "all removed".
      diff: p.operation === "archive" || proposedData === null ? [] : diffData(currentData, proposedData),
    };
  }
}

function schemaDrift(pending: PendingChangeEntity, pack: PackDefinition): ServiceError {
  return validationFailed(
    [
      {
        path: "",
        code: "schema_version_changed",
        message: `This change was staged against ${pack.type} schema v${pending.schemaVersion}; the pack is now v${pack.version}.`,
        expected: `schema version ${pack.version}`,
        received: `schema version ${pending.schemaVersion}`,
      },
    ],
    SCHEMA_DRIFT_HINT,
  );
}

function assertPending(pending: PendingChangeEntity): void {
  if (pending.status !== "pending") {
    fail({
      code: "INVALID_STATE",
      message: `Pending change ${pending.id} is already ${pending.status}; only pending changes can be resolved.`,
    });
  }
}

/** Best-effort preview of an invalid patch (the Inbox still shows what was proposed). */
function rawMerge(current: JsonObject, patch: JsonObject): JsonObject | null {
  try {
    const merged = applyMergePatch(current, patch);
    return isPlainObject(merged) ? merged : null;
  } catch {
    return null;
  }
}
