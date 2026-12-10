/**
 * Whose request this is, as far as writes go (spec 09 D4). Every way to obtain services in the
 * composition root takes one, so no page, action or route can reach tenant data without saying
 * whether it may write. Pure: imported by tests and client-safe code alike.
 */
export interface Principal {
  /** The public demo: reads only; every write is refused with READ_ONLY_DEMO (spec 09 D3). */
  readonly readOnly: boolean;
}

/** Cron jobs and post-commit background work (e.g. the link-preview sync after a real user's save). */
export const SYSTEM_PRINCIPAL: Principal = Object.freeze({ readOnly: false });
