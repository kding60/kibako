// HistoryService (spec 03 §4.3): revision history, undo/redo (revert) and the activity feed.
import { deepEqual } from "../json.ts";
import type { PackDefinition } from "../packs/types.ts";
import { upcast } from "../packs/upcast.ts";
import type {
  Actor,
  JsonObject,
  PendingChangeEntity,
  RecordEntity,
  RecordStatus,
  RevisionEntity,
  TenantRepos,
} from "../ports.ts";
import { validateRecord } from "../validation/validate-record.ts";
import { createMergePatch } from "../write-policy/merge-patch.ts";
import { prepareUpdate } from "../write-policy/prepare-update.ts";
import { inAgentContext } from "./agent-context.ts";
import { dropMissingMedia } from "./media-refs.ts";
import { formatReceipt } from "./receipt.ts";
import { err, ok, type Result, type RevertedRef, type RevisionSummary } from "./result.ts";
import {
  assertAgentMayWrite,
  changedFields,
  fail,
  isUser,
  makeUrls,
  notFound,
  readData,
  requirePack,
  revertedRefs,
  runService,
  type ServiceDeps,
  summarizeRevision,
  titleOf,
  type Urls,
  validationFailed,
} from "./support.ts";
import { changeStatus, replaceData, revisionActor, stageArchive, stagePending } from "./writes.ts";

export interface RevisionView extends RevisionEntity {
  changedFields: string[];
  /** For `revert` revisions: the revision it undid (`operation: "revert"` = this is a redo). */
  reverted?: RevertedRef;
}

export interface ActivityItem extends RevisionSummary {
  recordId: string;
  packType: string;
  /** Record title as of this revision. */
  title: string;
}

export interface RevertInput {
  recordId: string;
  /** Default: the record's latest revision by seq ("1-click Undo"). */
  revisionId?: string;
  /** Required to revert a revision that is not the latest (wipes the newer changes too). */
  discardNewer?: boolean;
}

/** At most this many newer revisions are listed in the stale-undo CONFLICT (`newerCount` is exact). */
export const MAX_NEWER_REVISIONS_LISTED = 20;

/**
 * `status`: the record's status after a direct revert (`revisionId` present), `"pending"` when an
 * agent's revert was staged in the Pending Inbox instead (`pendingChangeId` present, no revision),
 * or the unchanged current status for a no-op revert (neither id present).
 */
export interface RevertResult {
  recordId: string;
  /** The revision that was (or, when staged, will be) undone. */
  revertedRevisionId: string;
  status: "active" | "archived" | "pending";
  /** The new `revert` revision (revert it to redo). Absent when staged or a no-op. */
  revisionId?: string;
  /** The staged pending change (archive or update) when `status` is "pending". */
  pendingChangeId?: string;
  receipt: string;
  /** History page (applied), Pending Inbox anchor (staged) or record page (no-op). */
  url: string;
}

const STAGE_REFUSED_HINT =
  "Agents can only stage this kind of revert as a single reviewable change; ask the user to revert it from the record's history page instead.";

export class HistoryService {
  private readonly urls: Urls;

  constructor(private readonly deps: ServiceDeps) {
    this.urls = makeUrls(deps.appUrl);
  }

  private run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    return runService(this.deps.packs, fn);
  }

  /** Revisions of a record, newest first (limit 1..500, default 50). */
  list(
    userId: string,
    recordId: string,
    opts: { limit?: number } = {},
  ): Promise<Result<{ items: RevisionView[] }>> {
    return this.run(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.findById(recordId);
        if (!record) return err(await notFound(repos, recordId));
        const revisions = await repos.revisions.listForRecord(recordId, opts.limit);
        const reverted = await revertedRefs(repos, revisions);
        return ok({
          items: revisions.map((r) => {
            const target = r.revertsRevisionId ? reverted.get(r.revertsRevisionId) : undefined;
            return {
              ...r,
              changedFields: changedFields(r.previousData, r.newData),
              ...(target ? { reverted: target } : {}),
            };
          }),
        });
      }),
    );
  }

  /** Recent revisions across all packs, newest first (limit 1..200, default 20). */
  recentActivity(userId: string, limit?: number): Promise<Result<{ items: ActivityItem[] }>> {
    return this.run(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const revisions = await repos.revisions.listRecent(limit);
        const reverted = await revertedRefs(repos, revisions);
        return ok({
          items: revisions.map((r) => ({
            ...summarizeRevision(r, reverted),
            recordId: r.recordId,
            packType: r.packType,
            title: titleOf(this.deps.packs.get(r.packType), r.newData ?? r.previousData, r.recordId),
          })),
        });
      }),
    );
  }

  /**
   * Undo a revision: restore its previousData/previousStatus (a `create` → archive the record).
   * Stale-undo guard: reverting anything but the latest revision is a CONFLICT listing the newer
   * revisions, unless `discardNewer`. If the target state equals the current state nothing is
   * written (no-op, no revisionId).
   *
   * Users (`actor.kind === "user"`): always applied directly with a `revert` revision.
   * Anyone else gets agent behaviour ("auto-add, never auto-destroy", ADR-8):
   * - latest revision, resulting status active → applied directly (it restores a just-held state);
   * - resulting status archived (revert of a create / of a restore) → a pending `archive`
   *   (agent_archive) is staged instead; if the data would ALSO change → INVALID_STATE (refused);
   * - `discardNewer` (non-latest revision) → a pending `update` (non_additive_update) whose payload
   *   is the merge patch current → target data (`createMergePatch`); the record must be active
   *   (archived → INVALID_STATE: revert the archive first) and the patch must reproduce the target
   *   exactly (else INVALID_STATE);
   * - a record in the agent context (before or after) → staged the same way, even for the latest
   *   revision: every assistant reads it, so an agent never changes it directly. Restoring an
   *   archived one → INVALID_STATE (the user restores it).
   */
  revert(userId: string, actor: Actor, input: RevertInput): Promise<Result<RevertResult>> {
    return this.run<RevertResult>(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.lockById(input.recordId);
        if (!record) return fail(await notFound(repos, input.recordId));
        const pack = requirePack(this.deps.packs, record.packType);
        assertAgentMayWrite(actor, pack.type, await repos.packSettings.get(pack.type));

        const latest = await repos.revisions.latestForRecord(record.id);
        const target =
          input.revisionId === undefined ? latest : await repos.revisions.findById(input.revisionId);
        if (!target || target.recordId !== record.id) {
          return fail({ code: "NOT_FOUND", id: input.revisionId ?? record.id });
        }
        const isLatest = latest?.id === target.id;
        if (!isLatest && !input.discardNewer) {
          const newerCount = await repos.revisions.countForRecord(record.id, target.seq);
          const newer = (await repos.revisions.listForRecord(record.id, MAX_NEWER_REVISIONS_LISTED))
            .filter((r) => r.seq > target.seq)
            .map((r) => summarizeRevision(r));
          return fail({
            code: "CONFLICT",
            message:
              // Neutral on purpose (shown by the dashboard AND the MCP tool): each caller adds its own
              // "how to proceed" in its own vocabulary (MCP: discard_newer; dashboard: a confirm dialog).
              `Revision ${target.id} is not the latest change: ${newerCount} newer revision(s) would also be undone.`,
            newerRevisions: newer,
            newerCount,
          });
        }

        // The state to go back to.
        const current = readData(pack, record);
        let next: JsonObject = current;
        let nextStatus: RecordStatus = "archived"; // undoing a create = archiving (never deleting)
        if (target.previousData !== null) {
          // A photo whose upload is gone (deleted after its hold, spec 07 §4.4) is dropped, not restored.
          const restored = await dropMissingMedia(
            repos,
            upcast(pack, target.previousData, target.schemaVersion).data as JsonObject,
          );
          const gate = validateRecord(pack, restored);
          if (!gate.ok) {
            return fail(
              validationFailed(
                gate.errors,
                "That earlier state is no longer valid for the current pack schema; edit the record instead.",
              ),
            );
          }
          next = gate.data;
          nextStatus = target.previousStatus ?? "active";
        }
        const dataChanged = !deepEqual(current, next);
        const title = titleOf(pack, current, record.id);
        const reverted = { revertedOperation: target.operation, revertedAt: target.createdAt };

        if (!dataChanged && nextStatus === record.status) {
          const url = this.urls.record(record.id);
          return ok({
            recordId: record.id,
            revertedRevisionId: target.id,
            status: record.status,
            receipt: formatReceipt({
              kind: "alreadyReverted",
              pack: pack.displayName,
              title,
              ...reverted,
              url,
            }),
            url,
          });
        }

        const context = inAgentContext(pack, current) || inAgentContext(pack, next);
        if (!isUser(actor) && context && record.status === "archived") {
          return fail({
            code: "INVALID_STATE",
            message: `Every assistant would be told about record ${record.id} again, so only the user can restore it, in the dashboard.`,
          });
        }
        if (!isUser(actor) && (nextStatus === "archived" || !isLatest || context)) {
          return ok(
            await this.stageRevert(
              repos,
              actor,
              pack,
              record,
              { current, next, nextStatus, dataChanged },
              target,
            ),
          );
        }

        const by = revisionActor(actor);
        const { revision } =
          target.previousData === null
            ? await changeStatus(repos, record, "archived", "revert", by, target.id)
            : await replaceData(
                repos,
                pack,
                record,
                {
                  previous: current,
                  next,
                  status: nextStatus,
                  operation: "revert",
                  revertsRevisionId: target.id,
                },
                by,
                this.deps.clock.now(),
              );
        const url = this.urls.history(record.id);
        return ok({
          recordId: record.id,
          revertedRevisionId: target.id,
          revisionId: revision.id,
          status: nextStatus,
          receipt: formatReceipt({
            kind: "reverted",
            pack: pack.displayName,
            title: titleOf(pack, next, record.id),
            ...reverted,
            revisionId: revision.id,
            status: nextStatus,
            url,
          }),
          url,
        });
      }),
    );
  }

  /** Agent revert that must not auto-destroy: stage it as ONE pending change (see `revert`). */
  private async stageRevert(
    repos: TenantRepos,
    actor: Actor,
    pack: PackDefinition,
    record: RecordEntity,
    state: { current: JsonObject; next: JsonObject; nextStatus: RecordStatus; dataChanged: boolean },
    target: RevisionEntity,
  ): Promise<RevertResult> {
    const title = titleOf(pack, state.current, record.id);
    const refuse = (message: string): never =>
      fail({ code: "INVALID_STATE", message: `${message} ${STAGE_REFUSED_HINT}` });
    let pending: PendingChangeEntity;
    let fields: string[] | undefined;
    if (state.nextStatus === "archived") {
      if (state.dataChanged || record.status === "archived") {
        refuse(
          `Reverting revision ${target.id} would change the data of record ${record.id} and archive it.`,
        );
      }
      pending = await stageArchive(repos, actor, record, pack.version);
    } else {
      if (record.status === "archived") {
        refuse(
          `Record ${record.id} is archived; revert its latest change (the archive) first, then this revision.`,
        );
      }
      const patch = createMergePatch(state.current, state.next);
      const check = prepareUpdate(pack, { data: state.current, schemaVersion: pack.version }, patch);
      if (!check.ok || !deepEqual(check.next, state.next)) {
        refuse(`The state before revision ${target.id} cannot be expressed as a staged update.`);
      }
      fields = changedFields(state.current, state.next);
      pending = await stagePending(repos, actor, {
        packType: pack.type,
        recordId: record.id,
        operation: "update",
        payload: patch,
        schemaVersion: pack.version,
        reason: "non_additive_update",
      });
    }
    const url = this.urls.suggestions(pending.id);
    return {
      recordId: record.id,
      revertedRevisionId: target.id,
      status: "pending",
      pendingChangeId: pending.id,
      receipt: formatReceipt({
        kind: "staged",
        pack: pack.displayName,
        title,
        operation: pending.operation,
        ...(fields ? { changedFields: fields } : {}),
        pendingChangeId: pending.id,
        url,
      }),
      url,
    };
  }
}
