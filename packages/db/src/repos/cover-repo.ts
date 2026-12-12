import {
  type CoverEntity,
  type CoverRepo,
  type CoverState,
  type CoverStatus,
  RecordNotFoundError,
} from "@core/domain";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import { recordCovers } from "../schema/app.ts";
import type { TenantScope } from "./scope.ts";
import { isUuid } from "./util.ts";

type Row = typeof recordCovers.$inferSelect;

function toEntity(r: Row): CoverEntity {
  return {
    id: r.id,
    userId: r.userId,
    recordId: r.recordId,
    lookupKey: r.lookupKey,
    status: r.status as CoverStatus, // CHECK-constrained
    provider: r.provider,
    imageUrl: r.imageUrl,
    largeImageUrl: r.largeImageUrl,
    sourceUrl: r.sourceUrl,
    attemptedAt: r.attemptedAt,
    createdAt: r.createdAt,
  };
}

/** Record covers of one tenant (2026-12-11). Every query also filters by the bound user id. */
export class DrizzleCoverRepo implements CoverRepo {
  constructor(private readonly scope: TenantScope) {}

  private own(...conditions: (SQL | undefined)[]): SQL | undefined {
    return and(eq(recordCovers.userId, this.scope.userId), ...conditions);
  }

  async find(recordId: string): Promise<CoverEntity | null> {
    if (!isUuid(recordId)) return null;
    const rows = await this.scope.tx
      .select()
      .from(recordCovers)
      .where(this.own(eq(recordCovers.recordId, recordId)));
    return rows[0] ? toEntity(rows[0]) : null;
  }

  async listFor(recordIds: readonly string[]): Promise<CoverEntity[]> {
    const ids = recordIds.filter(isUuid);
    if (ids.length === 0) return [];
    const rows = await this.scope.tx
      .select()
      .from(recordCovers)
      .where(this.own(inArray(recordCovers.recordId, ids)));
    return rows.map(toEntity);
  }

  async put(recordId: string, state: CoverState): Promise<CoverEntity> {
    if (!isUuid(recordId)) throw new RecordNotFoundError("record", recordId);
    const set = {
      lookupKey: state.lookupKey,
      status: state.status,
      provider: state.provider,
      imageUrl: state.imageUrl,
      largeImageUrl: state.largeImageUrl,
      sourceUrl: state.sourceUrl,
      attemptedAt: state.attemptedAt,
    };
    try {
      // The composite FK (record_id, user_id) rejects another tenant's record like an unknown one.
      const [row] = await this.scope.tx
        .insert(recordCovers)
        .values({ userId: this.scope.userId, recordId, createdAt: state.attemptedAt, ...set })
        .onConflictDoUpdate({ target: [recordCovers.userId, recordCovers.recordId], set })
        .returning();
      if (!row) throw new Error("cover put returned no row");
      return toEntity(row);
    } catch (error) {
      if (isForeignKeyViolation(error)) throw new RecordNotFoundError("record", recordId);
      throw error;
    }
  }
}

function isForeignKeyViolation(error: unknown): boolean {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === "23503") return true;
  }
  return false;
}
