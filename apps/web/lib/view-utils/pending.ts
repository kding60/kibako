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
