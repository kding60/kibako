import type { TenantRepos, UnitOfWork } from "@core/domain";
import type { Db } from "./client.ts";
import { DrizzleLinkPreviewRepo } from "./repos/link-preview-repo.ts";
import { DrizzleMediaRepo } from "./repos/media-repo.ts";
import { DrizzlePackSettingsRepo } from "./repos/pack-settings-repo.ts";
import { DrizzlePendingChangeRepo } from "./repos/pending-change-repo.ts";
import { DrizzleRecordRepo } from "./repos/record-repo.ts";
import { DrizzleRevisionRepo } from "./repos/revision-repo.ts";
import { TenantScope } from "./repos/scope.ts";
import { DrizzleUserSettingsRepo } from "./repos/user-settings-repo.ts";
import { DrizzleViewConfigRepo } from "./repos/view-config-repo.ts";
import { withTenant } from "./tenant.ts";

/**
 * UnitOfWork port (spec 03 §1) on Drizzle: one `withTenant` transaction per call, repositories
 * bound to (tx, userId). Throwing inside `fn` rolls back. Repositories are invalidated when the
 * transaction settles, so they cannot be used after escaping `fn`.
 */
export class DrizzleUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Db) {}

  forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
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
        });
      } finally {
        scope.close();
      }
    });
  }
}
