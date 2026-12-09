import type { PackSetting, PackSettingsRepo } from "@core/domain";
import { and, eq, sql } from "drizzle-orm";
import { userPackSettings } from "../schema/app.ts";
import { toPackSetting } from "./mappers.ts";
import type { TenantScope } from "./scope.ts";

export class DrizzlePackSettingsRepo implements PackSettingsRepo {
  constructor(private readonly scope: TenantScope) {}

  async get(packType: string): Promise<PackSetting | null> {
    const rows = await this.scope.tx
      .select({ enabled: userPackSettings.enabled, captureMode: userPackSettings.captureMode })
      .from(userPackSettings)
      .where(and(eq(userPackSettings.userId, this.scope.userId), eq(userPackSettings.packType, packType)));
    return rows[0] ? toPackSetting(rows[0]) : null;
  }

  /** Only the given keys change on an existing row; a new row gets defaults for the rest. */
  async upsert(packType: string, s: Partial<PackSetting>): Promise<void> {
    const changes = {
      ...(s.enabled === undefined ? {} : { enabled: s.enabled }),
      ...(s.captureMode === undefined ? {} : { captureMode: s.captureMode }),
    };
    const insert = this.scope.tx
      .insert(userPackSettings)
      .values({ userId: this.scope.userId, packType, ...changes });
    if (Object.keys(changes).length === 0) {
      await insert.onConflictDoNothing();
      return;
    }
    await insert.onConflictDoUpdate({
      target: [userPackSettings.userId, userPackSettings.packType],
      set: { ...changes, updatedAt: sql`clock_timestamp()` },
    });
  }

  async listAll(): Promise<Record<string, PackSetting>> {
    const rows = await this.scope.tx
      .select()
      .from(userPackSettings)
      .where(eq(userPackSettings.userId, this.scope.userId));
    return Object.fromEntries(rows.map((r) => [r.packType, toPackSetting(r)]));
  }
}
