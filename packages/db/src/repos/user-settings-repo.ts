import { DEFAULT_USER_SETTINGS, type UserSettings, type UserSettingsRepo } from "@core/domain";
import { eq, sql } from "drizzle-orm";
import { userSettings } from "../schema/app.ts";
import type { TenantScope } from "./scope.ts";

/** One row per user (created on first `update`); no row = `DEFAULT_USER_SETTINGS`. */
export class DrizzleUserSettingsRepo implements UserSettingsRepo {
  constructor(private readonly scope: TenantScope) {}

  async get(): Promise<UserSettings> {
    const rows = await this.scope.tx
      .select({ allowChatApprovals: userSettings.allowChatApprovals })
      .from(userSettings)
      .where(eq(userSettings.userId, this.scope.userId));
    return rows[0] ? { allowChatApprovals: rows[0].allowChatApprovals } : { ...DEFAULT_USER_SETTINGS };
  }

  async update(p: Partial<UserSettings>): Promise<UserSettings> {
    const changes = p.allowChatApprovals === undefined ? {} : { allowChatApprovals: p.allowChatApprovals };
    const insert = this.scope.tx.insert(userSettings).values({ userId: this.scope.userId, ...changes });
    if (Object.keys(changes).length === 0) await insert.onConflictDoNothing();
    else {
      await insert.onConflictDoUpdate({
        target: userSettings.userId,
        set: { ...changes, updatedAt: sql`clock_timestamp()` },
      });
    }
    return this.get();
  }
}
