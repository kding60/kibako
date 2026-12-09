// Shared "Capture mode" section for every pack skill (SKILL.md + get_schema.instructions).
// Capture mode is a per-user setting (ADR-8), so skills must never hard-code it.

/**
 * @param packType  the pack's slug, used in the get_schema call
 * @param examples  what a direct user command looks like for this pack (for `explicit`)
 */
export function captureModeSection(packType: string, examples: string): string {
  return `## Capture mode

Capture mode decides whether your writes are saved directly or staged in the user's **Pending Inbox** for approval. The user can change it per pack at any time, so **never assume it**: read \`capture_mode\` from \`get_schema({ "pack_type": "${packType}" })\` before writing in a session.

- **\`auto\`** — new records and *additive* updates (filling an empty field, appending to a list) are saved immediately (\`status: "active"\`). Updates that overwrite or remove stored data are staged for review instead. Pass \`mode: "suggest"\` to stage a write you are unsure the user wants.
- **\`suggest\`** — every create and update is staged in the Pending Inbox (\`status: "pending"\`). Passing \`mode: "auto"\` does not change that.
- **\`explicit\`** — write **only** when the user directly tells you to save or change something in this pack (${examples}). Never capture proactively from conversation. When the user did ask, pass \`mode: "auto"\`: it states that the user explicitly commanded this write (additive writes are then saved; overwrites are still staged). Without it the write is staged.
- In every mode, \`delete_record\` is staged for review.

**Never say a write was saved when \`status\` is \`"pending"\`.** Say it is waiting for the user's approval in the Pending Inbox. A pending result is a normal outcome, not an error: do not retry it.`;
}
