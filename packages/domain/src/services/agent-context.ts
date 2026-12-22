// Agent context (2026-12-21): records whose `pack.agentContext.field` is true are told to every
// connected assistant at the start of a conversation (`get_context`). Whatever an assistant can put
// there reaches all the others, so it is the person's alone: agents cannot set or clear the flag, and
// anything that would change what a flagged record says waits for approval.
import type { PackDefinition } from "../packs/types.ts";
import type { JsonObject } from "../ports.ts";
import { fail, validationFailed } from "./support.ts";

/** At most this many records are handed to an assistant, the most recently changed first. */
export const AGENT_CONTEXT_LIMIT = 20;

export const AGENT_CONTEXT_HINT =
  "Leave this field out of the write: only the user chooses what assistants always know, in the dashboard.";

export function inAgentContext(pack: PackDefinition, data: JsonObject | null): boolean {
  return pack.agentContext !== undefined && data?.[pack.agentContext.field] === true;
}

/** Aborts with VALIDATION_FAILED when an agent's write sets or clears the flag. `previous` null = a create. */
export function assertAgentLeavesContext(
  pack: PackDefinition,
  previous: JsonObject | null,
  next: JsonObject,
): void {
  if (!pack.agentContext || inAgentContext(pack, previous) === inAgentContext(pack, next)) return;
  fail(
    validationFailed(
      [
        {
          path: `/${pack.agentContext.field}`,
          code: "context_dashboard_managed",
          message: "Only the user can set this, in the dashboard; leave it out of the write.",
        },
      ],
      AGENT_CONTEXT_HINT,
    ),
  );
}
