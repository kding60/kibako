import "server-only";
import { assertRuntimeRoleSafe, createDb, type Db, DrizzleUnitOfWork } from "@core/db";
import type { TenantRepos, UnitOfWork } from "@core/domain";
import { type Env, getEnv, signUpPolicy } from "./env.ts";

/**
 * Database singletons (spec 02 §3, ADR-3), created lazily on first use.
 *
 *  - app db (`DATABASE_URL`, role app_user): tenant data, only ever through `UnitOfWork.forTenant`.
 *  - auth db (`DATABASE_URL_MIGRATIONS ?? DATABASE_URL`, owner): Better Auth tables, which app_user
 *    has no privileges on (spec 02 "Decision"). Locally both may be the same URL.
 */
let appDb: Db | undefined;
let authDb: Db | undefined;
let roleCheck: Promise<void> | undefined;

export function getAppDb(): Db {
  appDb ??= createDb({ url: getEnv().DATABASE_URL });
  return appDb;
}

export function getAuthDb(): Db {
  const env = getEnv();
  authDb ??= createDb({ url: env.DATABASE_URL_MIGRATIONS ?? env.DATABASE_URL });
  return authDb;
}

/**
 * Whether the runtime-role guard must run: in production with open sign-up (several people's data in
 * one database), unless explicitly waived. A single-owner install may connect as the database owner:
 * every tenant transaction still switches to app_user (`SET LOCAL ROLE`), so RLS applies either way;
 * the separate login role only guards against a future query that skips `forTenant`, which matters
 * when strangers share the database.
 */
export function shouldAssertRuntimeRole(
  env: Pick<Env, "NODE_ENV" | "ALLOW_UNSAFE_DB_ROLE" | "SIGN_UP">,
): boolean {
  return env.NODE_ENV === "production" && env.ALLOW_UNSAFE_DB_ROLE !== "1" && signUpPolicy(env) === "open";
}

/**
 * Runs `assertRuntimeRoleSafe` once per process (memoized; a failure stays failed, so every tenant
 * transaction fails closed instead of running RLS-bypassing queries).
 */
function ensureRuntimeRoleSafe(db: Db): Promise<void> {
  if (!shouldAssertRuntimeRole(getEnv())) return Promise.resolve();
  roleCheck ??= assertRuntimeRoleSafe(db).catch((error: unknown) => {
    console.error("[db] runtime role check failed:", error instanceof Error ? error.message : error);
    throw error;
  });
  return roleCheck;
}

export interface BatchableUnitOfWork extends UnitOfWork {
  batchForTenant<T>(userId: string, fn: () => Promise<T>): Promise<T>;
}

/**
 * A UnitOfWork that awaits a one-time precondition before the first tenant transaction.
 * Exported for tests; the app uses `getAppUnitOfWork()`.
 */
export class GuardedUnitOfWork implements UnitOfWork {
  constructor(
    private readonly inner: UnitOfWork & Partial<BatchableUnitOfWork>,
    private readonly guard: () => Promise<void>,
  ) {}

  async forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
    await this.guard();
    return this.inner.forTenant(userId, fn);
  }

  async batchForTenant<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    await this.guard();
    return this.inner.batchForTenant ? this.inner.batchForTenant(userId, fn) : fn();
  }
}

let uow: GuardedUnitOfWork | undefined;

export function getAppUnitOfWork(): GuardedUnitOfWork {
  if (!uow) {
    const db = getAppDb();
    uow = new GuardedUnitOfWork(new DrizzleUnitOfWork(db), () => ensureRuntimeRoleSafe(db));
  }
  return uow;
}

/**
 * Runs multiple read-only service calls for `userId` inside a single tenant transaction,
 * avoiding repeated `BEGIN` / `set_config` / `COMMIT` round-trips per page load.
 */
export function withTenantBatch<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return getAppUnitOfWork().batchForTenant(userId, fn);
}
