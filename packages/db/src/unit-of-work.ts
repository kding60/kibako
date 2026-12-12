import { AsyncLocalStorage } from "node:async_hooks";
import { READ_REPO_METHODS, type TenantRepos, type UnitOfWork } from "@core/domain";
import type { Db } from "./client.ts";
import { DrizzleCoverRepo } from "./repos/cover-repo.ts";
import { DrizzleLinkPreviewRepo } from "./repos/link-preview-repo.ts";
import { DrizzleMediaRepo } from "./repos/media-repo.ts";
import { DrizzlePackSettingsRepo } from "./repos/pack-settings-repo.ts";
import { DrizzlePendingChangeRepo } from "./repos/pending-change-repo.ts";
import { DrizzleRecordLinkRepo } from "./repos/record-link-repo.ts";
import { DrizzleRecordRepo } from "./repos/record-repo.ts";
import { DrizzleRevisionRepo } from "./repos/revision-repo.ts";
import { TenantScope } from "./repos/scope.ts";
import { DrizzleUserSettingsRepo } from "./repos/user-settings-repo.ts";
import { DrizzleViewConfigRepo } from "./repos/view-config-repo.ts";
import { withTenant } from "./tenant.ts";

interface ActiveBatch {
  userId: string;
  repos: TenantRepos;
}

/**
 * UnitOfWork port (spec 03 §1) on Drizzle: one `withTenant` transaction per call, repositories
 * bound to (tx, userId). Throwing inside `fn` rolls back. Repositories are invalidated when the
 * transaction settles, so they cannot be used after escaping `fn`.
 *
 * `batchForTenant` shares one tenant transaction across multiple read-only service calls for the
 * same `userId` (cutting N `BEGIN + set_config + COMMIT` round-trips down to 1 on remote Postgres).
 * Inside a batch only repository reads are callable: a nested `forTenant` reuses the outer
 * transaction, so a write there would not roll back on its own `ServiceAbort` and its post-commit
 * hook would fire before the commit. A write throws a `TypeError` (a bug, never a service error).
 */
/** `repos` with only the declared read methods callable (see `READ_REPO_METHODS`). */
function batchReadOnly(repos: TenantRepos): TenantRepos {
  const wrap = <K extends keyof TenantRepos>(key: K): TenantRepos[K] => {
    const allowed = new Set<string>(READ_REPO_METHODS[key]);
    return new Proxy(repos[key], {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== "function" || (typeof prop === "string" && allowed.has(prop))) {
          return typeof value === "function" ? value.bind(target) : value;
        }
        return () =>
          Promise.reject(
            new TypeError(
              `DrizzleUnitOfWork: ${key}.${String(prop)} is a write; batchForTenant is for reads only`,
            ),
          );
      },
    });
  };
  return {
    records: wrap("records"),
    revisions: wrap("revisions"),
    pending: wrap("pending"),
    viewConfigs: wrap("viewConfigs"),
    packSettings: wrap("packSettings"),
    userSettings: wrap("userSettings"),
    media: wrap("media"),
    linkPreviews: wrap("linkPreviews"),
    covers: wrap("covers"),
    links: wrap("links"),
  };
}

export class DrizzleUnitOfWork implements UnitOfWork {
  private readonly batch = new AsyncLocalStorage<ActiveBatch>();

  constructor(private readonly db: Db) {}

  private runInTransaction<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
    return withTenant(this.db, userId, async (tx) => {
      const scope = new TenantScope(tx, userId);
      try {
        return await fn({
          records: new DrizzleRecordRepo(scope),
          revisions: new DrizzleRevisionRepo(scope),
          pending: new DrizzlePendingChangeRepo(scope),
          viewConfigs: new DrizzleViewConfigRepo(scope),
          packSettings: new DrizzlePackSettingsRepo(scope),
          userSettings: new DrizzleUserSettingsRepo(scope),
          media: new DrizzleMediaRepo(scope),
          linkPreviews: new DrizzleLinkPreviewRepo(scope),
          covers: new DrizzleCoverRepo(scope),
          links: new DrizzleRecordLinkRepo(scope),
        });
      } finally {
        scope.close();
      }
    });
  }

  forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
    const active = this.batch.getStore();
    if (active) {
      if (active.userId !== userId) {
        return Promise.reject(
          new TypeError("DrizzleUnitOfWork: cannot switch tenant inside an active batch"),
        );
      }
      return fn(active.repos);
    }
    return this.runInTransaction(userId, fn);
  }

  batchForTenant<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const active = this.batch.getStore();
    if (active) {
      if (active.userId !== userId) {
        return Promise.reject(
          new TypeError("DrizzleUnitOfWork: cannot switch tenant inside an active batch"),
        );
      }
      return fn();
    }
    return this.runInTransaction(userId, (repos) =>
      this.batch.run({ userId, repos: batchReadOnly(repos) }, fn),
    );
  }
}
