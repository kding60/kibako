import type { ViewConfigRepo } from "@core/domain";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { userViewConfigs } from "../schema/app.ts";
import type { TenantScope } from "./scope.ts";

export class DrizzleViewConfigRepo implements ViewConfigRepo {
  constructor(private readonly scope: TenantScope) {}

  private forPack(packType: string): SQL | undefined {
    return and(eq(userViewConfigs.userId, this.scope.userId), eq(userViewConfigs.packType, packType));
  }

  async get(packType: string): Promise<unknown | null> {
    const rows = await this.scope.tx
      .select({ viewOverride: userViewConfigs.viewOverride })
      .from(userViewConfigs)
      .where(this.forPack(packType));
    return rows[0]?.viewOverride ?? null;
  }

  async upsert(packType: string, override: unknown): Promise<void> {
    await this.scope.tx
      .insert(userViewConfigs)
      .values({ userId: this.scope.userId, packType, viewOverride: override })
      .onConflictDoUpdate({
        target: [userViewConfigs.userId, userViewConfigs.packType],
        set: { viewOverride: override, updatedAt: sql`clock_timestamp()` },
      });
  }

  async remove(packType: string): Promise<void> {
    await this.scope.tx.delete(userViewConfigs).where(this.forPack(packType));
  }
}
