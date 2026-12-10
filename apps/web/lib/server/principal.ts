/**
 * Whose request this is, as far as writes go (spec 09 D4). Every way to obtain services in the
 * composition root takes one, so no page, action or route can reach tenant data without saying
 * whether it may write. Pure: imported by tests and client-safe code alike.
 *
 * Branded: an object literal such as `{ readOnly: false }` does not type-check as a Principal. The only
 * ways to get one are the constants below and `principalFor`, whose callers are confined by
 * tooling/repo-checks (session resolution, MCP token resolution, cached reads keyed by a session).
 */
declare const principalBrand: unique symbol;

export interface Principal {
  /** The public demo: reads only; every write is refused with READ_ONLY_DEMO (spec 09 D3). */
  readonly readOnly: boolean;
  readonly [principalBrand]: true;
}

const make = (readOnly: boolean): Principal => Object.freeze({ readOnly }) as Principal;

/** Cron jobs and post-commit background work (e.g. the link-preview sync after a real user's save). */
export const SYSTEM_PRINCIPAL: Principal = make(false);

/** A read-only principal (the public demo). */
export const READ_ONLY_PRINCIPAL: Principal = make(true);

/** For code that has already resolved write access from an authenticated session or token. */
export function principalFor(readOnly: boolean): Principal {
  return readOnly ? READ_ONLY_PRINCIPAL : SYSTEM_PRINCIPAL;
}
