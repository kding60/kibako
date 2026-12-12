// Shared shapes for server actions: Result<T, ServiceError> → a serializable, UI-ready ActionResult.
// Not a "use server" module (those may only export async functions).
import type { Result, RevisionActorKind, RevisionSummary, ServiceError } from "@core/domain";
import type { z } from "zod";

export interface FieldError {
  /** JSON Pointer into the record data ("" = whole record). */
  path: string;
  message: string;
}

export interface ActionRevision {
  id: string;
  operation: string;
  actor: RevisionActorKind;
  actorDetail: string | null;
  changedFields: string[];
  createdAt: string;
}

export interface ActionError {
  code: ServiceError["code"] | "BAD_INPUT";
  message: string;
  fieldErrors?: FieldError[];
  /** DUPLICATE_CANDIDATE: existing records with the same identity. */
  candidates?: { id: string; title: string }[];
  /** CONFLICT from the stale-undo guard: the revisions a revert would also discard. */
  newerRevisions?: ActionRevision[];
  /** CONFLICT: total number of newer revisions (the list may be capped). */
  newerCount?: number;
  /** Approval errors: the pending change's status after the attempt ("failed" = will not apply). */
  pendingStatus?: string;
}

export type ActionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: ActionError };

export const USER_ACTOR = { kind: "user", detail: "dashboard" } as const;

function revisionOut(r: RevisionSummary): ActionRevision {
  return { ...r, createdAt: new Date(r.createdAt).toISOString() };
}

/** Human message + structured details for each service error. */
export function toActionError(error: ServiceError & { pendingStatus?: string }): ActionError {
  const mapped = mapServiceError(error);
  return error.pendingStatus === undefined ? mapped : { ...mapped, pendingStatus: error.pendingStatus };
}

function mapServiceError(error: ServiceError): ActionError {
  switch (error.code) {
    case "VALIDATION_FAILED":
      return {
        code: error.code,
        message:
          error.errors.length === 1
            ? `Not saved: ${error.errors[0]?.peopleMessage ?? error.errors[0]?.message ?? "a field is invalid."}`
            : `Not saved: ${error.errors.length} fields need fixing.`,
        fieldErrors: error.errors.map((e) => ({ path: e.path, message: e.peopleMessage ?? e.message })),
      };
    case "UNKNOWN_PACK":
      return { code: error.code, message: `There is no pack called "${error.packType}".` };
    case "PACK_DISABLED":
      return { code: error.code, message: `The ${error.packType} pack is turned off in Settings.` };
    case "NOT_FOUND":
      return {
        code: error.code,
        message: error.pendingChanges?.length
          ? "This record is still waiting for approval in Suggestions."
          : "This record no longer exists.",
      };
    case "PACK_MISMATCH":
      return { code: error.code, message: `This record belongs to ${error.actual}, not ${error.expected}.` };
    case "DUPLICATE_CANDIDATE":
      return {
        code: error.code,
        message:
          error.candidates.length === 1
            ? `“${error.candidates[0]?.title}” already exists.`
            : `${error.candidates.length} similar records already exist.`,
        candidates: error.candidates,
      };
    case "INVALID_STATE":
      return { code: error.code, message: error.message };
    case "CONFLICT":
      return {
        code: error.code,
        message: error.message,
        newerRevisions: error.newerRevisions?.map(revisionOut),
        newerCount: error.newerCount,
      };
    case "FORBIDDEN":
      return { code: error.code, message: error.message };
    case "READ_ONLY_DEMO":
      // The demo dialog's copy (spec 09 D5); the client opens the dialog for this code.
      return { code: error.code, message: error.message };
    default:
      return { code: "INVALID_STATE", message: "Something went wrong." };
  }
}

export function badInput(error: z.ZodError): { ok: false; error: ActionError } {
  return {
    ok: false,
    error: {
      code: "BAD_INPUT",
      message: "The request was malformed.",
      fieldErrors: error.issues.map((i) => ({ path: `/${i.path.join("/")}`, message: i.message })),
    },
  };
}

/** Map a service Result; `pick` selects the serializable fields the client needs. */
export function mapResult<T, O extends object>(result: Result<T>, pick: (value: T) => O): ActionResult<O> {
  if (!result.ok) return { ok: false, error: toActionError(result.error) };
  return { ok: true, ...pick(result.value) };
}
