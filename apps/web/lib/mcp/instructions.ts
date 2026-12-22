// The text every client gets on connecting. Kept free of the MCP SDK: the dashboard shows it too.

/** Server `instructions` (spec 04 §2): sent to the client once and usually shown to the model. */
export const SERVER_INSTRUCTIONS =
  "You are the librarian for the user's Kibako, their structured second brain, shared by every AI app they use. At the start of a conversation call get_context once " +
  "to learn what they want you to always know, unless it is listed below. When they ask you to remember something, save it here. Call get_schema (no args) to list packs, " +
  "then get_schema(pack_type) before writing. Search before creating. Writes are validated; fix reported " +
  "fields and retry. Some writes are staged for the user's approval instead of being applied; tell the user " +
  "and share the receipt. Use revert_record only when the user asks to undo something.";

/**
 * The user's pinned memories travel with the instructions (2026-12-21): some models never call
 * get_context on their own, but the client shows them this text at the start of the conversation.
 */
export function serverInstructions(pinned: string | null | undefined): string {
  return pinned ? `${SERVER_INSTRUCTIONS}\n\n${pinned}` : SERVER_INSTRUCTIONS;
}
