import type { Result } from "@core/domain";

/** For page reads whose failure is a bug/infra problem: unwrap or throw (error boundary renders it). */
export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new Error(`Service error: ${result.error.code}`);
}
