// The pure part of the update path (spec 03 §4.1 step 3), shared by RecordService.upsert and
// PendingService.approve so both classify identically.
import { UnsafeKeyError } from "../errors.ts";
import type { PackDefinition } from "../packs/types.ts";
import { upcast } from "../packs/upcast.ts";
import type { JsonObject } from "../ports.ts";
import { type GateError, gateFailure, validateRecord } from "../validation/validate-record.ts";
import { classifyUpdate, type UpdateClassification } from "./classify-update.ts";
import { applyMergePatch } from "./merge-patch.ts";

export type PreparedUpdate =
  | {
      ok: true;
      /** Stored data upcast to `pack.version` (ADR-11): the "before" side of the classification. */
      previous: JsonObject;
      /** The gate's PARSED output of merge(previous, patch): defaults applied, strings trimmed. Persist this. */
      next: JsonObject;
      /** Always `pack.version`. */
      schemaVersion: number;
      /** classifyUpdate(previous, next) — computed on parsed output, never on the raw merge. */
      classification: UpdateClassification;
      /** false → no effective change: callers return without writing anything. */
      changed: boolean;
    }
  | { ok: false; errors: GateError[]; hint: string };

/**
 * upcast(stored) → applyMergePatch(…, patch) → validateRecord → classifyUpdate(upcast, parsed).
 * Classifying the parsed output matters: a patch that re-sends a list but omits a defaulted key
 * (`gift_ideas: [{ idea: "x" }]` where `purchased` defaults to false) is not a removal.
 * An unsafe key in the patch (`__proto__`, `constructor`, `prototype`) is a gate error
 * (`code: "unsafe_key"`), not an exception. Throws only for bugs (e.g. a missing pack migration).
 */
export function prepareUpdate(
  pack: PackDefinition,
  current: { data: JsonObject; schemaVersion: number },
  patch: JsonObject,
): PreparedUpdate {
  const previous = upcast(pack, current.data, current.schemaVersion).data as JsonObject;
  let merged: JsonObject;
  try {
    merged = applyMergePatch(previous, patch);
  } catch (error) {
    if (!(error instanceof UnsafeKeyError)) throw error;
    return gateFailure(pack, [
      {
        path: error.path,
        code: "unsafe_key",
        message: `Field name "${error.key}" is not allowed.`,
      },
    ]);
  }
  const gate = validateRecord(pack, merged);
  if (!gate.ok) return gate;
  const classification = classifyUpdate(previous, gate.data);
  return {
    ok: true,
    previous,
    next: gate.data,
    schemaVersion: pack.version,
    classification,
    changed: classification.changedPaths.length > 0,
  };
}
