// One- or two-line receipts for agents and toasts (spec 03 §4.1). Pure; never more than 2 lines.
import type { PendingOp, RecordStatus, RevisionOp } from "../ports.ts";

export type ReceiptInput =
  | {
      kind: "saved";
      /** Pack display name, e.g. "Relationships". */
      pack: string;
      title: string;
      action: "created" | "updated" | "archived" | "restored";
      changedFields?: string[];
      revisionId: string;
      /** History page of the record (undo lives there). */
      url: string;
    }
  | { kind: "unchanged"; pack: string; title: string; url: string }
  | {
      kind: "staged";
      pack: string;
      title: string;
      operation: PendingOp;
      changedFields?: string[];
      pendingChangeId: string;
      /** Pending Inbox anchor of the change. */
      url: string;
    }
  | {
      kind: "approved";
      pack: string;
      title: string;
      operation: PendingOp;
      pendingChangeId: string;
      /** Absent when the approval turned out to be a no-op (nothing written). */
      revisionId?: string;
      url: string;
    }
  | {
      kind: "rejected";
      pack: string;
      title: string;
      operation: PendingOp;
      pendingChangeId: string;
      url: string;
    }
  | {
      /** A revert whose target state equals the current state: nothing was written. */
      kind: "alreadyReverted";
      pack: string;
      title: string;
      revertedOperation: RevisionOp;
      revertedAt: Date;
      url: string;
    }
  | {
      kind: "reverted";
      pack: string;
      title: string;
      revertedOperation: RevisionOp;
      revertedAt: Date;
      revisionId: string;
      status: RecordStatus;
      url: string;
    };

const MAX_TITLE = 80;
const MAX_FIELDS = 8;

/** Titles come from user data: collapse whitespace (no line breaks!) and cap the length. */
function clean(text: string, max = MAX_TITLE): string {
  const single = text.replace(/\s+/g, " ").trim() || "(untitled)";
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

function fieldList(fields: string[] | undefined): string {
  if (!fields || fields.length === 0) return "";
  const shown = fields.slice(0, MAX_FIELDS).map((f) => clean(f, 40));
  const more = fields.length > MAX_FIELDS ? `, +${fields.length - MAX_FIELDS} more` : "";
  return `${shown.join(", ")}${more}`;
}

/** "2026-01-01 14:02 UTC": timezone-free so receipts are deterministic. */
function formatTime(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

const STAGED_VERB: Record<PendingOp, string> = { create: "new", update: "update to", archive: "archive of" };

/** Formats a receipt: at most two lines, the second always carries the dashboard URL. */
export function formatReceipt(input: ReceiptInput): string {
  const subject = `${clean(input.pack, 40)} › ${clean(input.title)}`;
  switch (input.kind) {
    case "saved": {
      const fields = input.action === "updated" ? fieldList(input.changedFields) : "";
      const detail = fields ? `${input.action}: ${fields}` : input.action;
      return `Saved ${subject} (${detail}; revision ${input.revisionId}).\nUndo/view: ${input.url}`;
    }
    case "unchanged":
      return `No changes to ${subject} (already up to date; nothing written).\nView: ${input.url}`;
    case "staged": {
      const fields = input.operation === "update" ? fieldList(input.changedFields) : "";
      const what = fields ? ` (${fields})` : "";
      return (
        `Staged for review: ${STAGED_VERB[input.operation]} ${subject}${what} — pending change ` +
        `${input.pendingChangeId}, NOT saved until the user approves it.\n` +
        `Staged for review in Suggestions: ${input.url}`
      );
    }
    case "approved": {
      // Nothing to undo when nothing was written: no "Undo" link then.
      const rev = input.revisionId ? `; revision ${input.revisionId}` : "; no effective change";
      const link = input.revisionId ? "Undo/view" : "View";
      return `Approved ${input.operation} of ${subject} (pending change ${input.pendingChangeId}${rev}).\n${link}: ${input.url}`;
    }
    case "rejected":
      return `Rejected ${input.operation} of ${subject} (pending change ${input.pendingChangeId}; nothing written).\nSuggestions: ${input.url}`;
    case "alreadyReverted":
      return (
        `Already in that state: ${subject} already matches its state before the ` +
        `${input.revertedOperation} at ${formatTime(input.revertedAt)} (nothing written).\nView: ${input.url}`
      );
    case "reverted": {
      // The new revision id IS the redo handle: reverting it re-applies what was just undone.
      const archived = input.status === "archived" ? " (now archived)" : "";
      const what =
        input.revertedOperation === "revert"
          ? `Redid ${subject}: undid the undo from ${formatTime(input.revertedAt)}${archived}`
          : `Undid the ${input.revertedOperation} of ${subject} from ${formatTime(input.revertedAt)}${archived}`;
      return (
        `${what} (revision ${input.revisionId}). To redo, call revert_record with revision_id ` +
        `${input.revisionId}.\nHistory: ${input.url}`
      );
    }
  }
}
