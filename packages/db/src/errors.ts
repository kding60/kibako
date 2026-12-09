// Errors thrown by @core/db. Repository errors are the shared domain classes, so services catch the
// same class whichever UnitOfWork adapter is wired in.
export {
  IdConflictError,
  InvalidCursorError,
  RecordNotFoundError,
  StaleStateError,
} from "@core/domain";

/** The runtime connection's role could bypass RLS or table privileges (see assertRuntimeRoleSafe). */
export class UnsafeRuntimeRoleError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Unsafe runtime database role:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    this.name = "UnsafeRuntimeRoleError";
    this.problems = problems;
  }
}

/** Postgres SQLSTATE of a (possibly DrizzleQueryError-wrapped) driver error. */
export function sqlStateOf(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 4 && e instanceof Error; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = e.cause;
  }
  return undefined;
}

/** Name of the violated constraint of a (possibly wrapped) driver error, if the driver reports it. */
export function constraintOf(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 4 && e instanceof Error; i++) {
    const c = (e as { constraint?: unknown }).constraint;
    if (typeof c === "string") return c;
    e = e.cause;
  }
  return undefined;
}
