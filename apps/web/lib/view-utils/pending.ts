// Display labels for pending changes (Inbox, Home). Presentation only.

export const OPERATION_LABEL = {
  create: "New record",
  update: "Suggested edit",
  archive: "Archive request",
} as const;

/** Why a change was held for review, in the user's words. Unknown reasons render nothing. */
export const PENDING_REASON: Record<string, string> = {
  capture_mode_suggest: "This pack asks before saving.",
  non_additive_update: "Changes or removes existing information.",
  agent_archive: "Assistants can’t archive on their own.",
  explicit_pack: "This pack only saves when you ask.",
};

const isEmpty = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * The reason line for one change. A non-additive update says "removes" only when it does remove
 * something (a field emptied); otherwise it is just a change to something already there.
 */
export function pendingReasonLabel(
  reason: string,
  diff: readonly { before?: unknown; after?: unknown }[] | undefined,
): string | undefined {
  if (reason !== "non_additive_update" || !diff) return PENDING_REASON[reason];
  // A pure addition is only held when every assistant would read it (a pinned memory).
  if (diff.length > 0 && diff.every((d) => isEmpty(d.before))) {
    return "Adds to something your assistants always read.";
  }
  const removes = diff.some((d) => (d.before ?? null) !== null && (d.after ?? null) === null);
  return removes ? PENDING_REASON[reason] : "Changes something you already had.";
}
