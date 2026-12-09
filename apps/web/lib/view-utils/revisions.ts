import type { ApprovedVia, RevertedRef, RevisionActorKind, RevisionSummary } from "@core/domain";
import { formatDateValue } from "./dates";
import { humanize } from "./format";

export function agentName(detail: string | null): string {
  if (!detail || detail === "dashboard") return "AI assistant";
  return detail.length > 40 ? `${detail.slice(0, 39)}…` : detail;
}

export const OPERATION_VERB: Record<string, string> = {
  create: "added",
  update: "updated",
  archive: "archived",
  restore: "restored",
  revert: "undid a change to",
};

const VIA_APP = " via:app";

/** Who/how fields of a revision that drive its label. */
export interface RevisionAttribution {
  actor: RevisionActorKind;
  actorDetail: string | null;
  /** Absent on older data / callers: the actor detail suffix " via:app" still marks chat approvals. */
  approvedVia?: ApprovedVia | null;
}

/** How a revision got applied: approved in the dashboard Inbox, approved in a chat card, or neither. */
export function approvalOf(r: RevisionAttribution): ApprovedVia | null {
  if (r.approvedVia) return r.approvedVia;
  return r.actor === "agent" && r.actorDetail?.endsWith(VIA_APP) ? "chat" : null;
}

/** The agent's client name without the " via:app" resolver marker. */
export function clientName(detail: string | null): string {
  const raw = detail?.endsWith(VIA_APP) ? detail.slice(0, -VIA_APP.length) : detail;
  return agentName(raw ?? null);
}

/**
 * Display label of who made a change:
 * "You" · "Claude Code" · "Claude Code · approved by you" (dashboard approval) ·
 * "Approved in chat (Claude)" (MCP Apps card approval) · "Link preview" (a system change, spec 08).
 */
export function actorLabel(r: RevisionAttribution): string {
  if (r.actor === "user") return "You";
  // Spec 08: the server's own change (the photo taken from a recipe's link), never an assistant.
  if (r.actor === "system") return "Link preview";
  const via = approvalOf(r);
  if (via === "chat") return `Approved in chat (${clientName(r.actorDetail)})`;
  if (via === "dashboard") return `${clientName(r.actorDetail)} · approved by you`;
  return clientName(r.actorDetail);
}

/**
 * Verb phrase for a revision. Reverts say what they undid: "undid the update from 2 hours ago";
 * a revert of a revert is a redo: "redid the change undone 5 minutes ago".
 */
export function operationPhrase(
  r: { operation: RevisionSummary["operation"]; reverted?: RevertedRef },
  now?: Date,
): string {
  if (r.operation === "revert" && r.reverted) {
    const when = formatDateValue(r.reverted.createdAt, "relative", now)?.text ?? "earlier";
    return r.reverted.operation === "revert"
      ? `redid the change undone ${when}`
      : `undid the ${r.reverted.operation} from ${when}`;
  }
  return OPERATION_VERB[r.operation] ?? r.operation;
}

/**
 * Whether the history page offers "Revert to before this" on a revision. Not on the one that
 * created the record: nothing came before it, and reverting it means archiving the record (spec 03
 * §4.3), which the record page offers under its own name ("Archive").
 */
export function offersRevertToBefore(r: { operation: RevisionSummary["operation"] }): boolean {
  return r.operation !== "create";
}

/** "You updated notes, interests" / "Claude Code · approved by you added this record". */
export function revisionSummary(
  r: Pick<RevisionSummary, "operation" | "actor" | "actorDetail" | "changedFields"> &
    Partial<Pick<RevisionSummary, "approvedVia" | "reverted">>,
  now?: Date,
): string {
  return `${actorLabel(r)} ${revisionAction(r, now)}`;
}

/** What a revision did, without who: "updated notes, interests" / "added this record". */
export function revisionAction(
  r: Pick<RevisionSummary, "operation" | "changedFields"> & Partial<Pick<RevisionSummary, "reverted">>,
  now?: Date,
): string {
  if (r.operation === "update" && r.changedFields.length > 0) {
    return `updated ${r.changedFields.map(humanize).join(", ")}`;
  }
  const phrase = operationPhrase(r, now);
  return r.operation === "revert" ? phrase : `${phrase} this record`;
}
