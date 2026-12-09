import {
  clampLimit,
  type PendingChangeEntity,
  type PendingChangeRepo,
  type PendingListQuery,
  type PendingStatus,
  REPO_LIMITS,
  RecordNotFoundError,
  StaleStateError,
} from "@core/domain";
import { and, asc, count, desc, eq, gt, lt, type SQL, sql } from "drizzle-orm";
import { pendingChanges } from "../schema/app.ts";
import { toPendingEntity } from "./mappers.ts";
import type { TenantScope } from "./scope.ts";
import { isUuid } from "./util.ts";

export class DrizzlePendingChangeRepo implements PendingChangeRepo {
  constructor(private readonly scope: TenantScope) {}

  private get mine(): SQL {
    return eq(pendingChanges.userId, this.scope.userId);
  }

  async insert(
    p: Omit<PendingChangeEntity, "id" | "userId" | "status" | "failure" | "createdAt" | "resolvedAt">,
  ): Promise<PendingChangeEntity> {
    const rows = await this.scope.tx
      .insert(pendingChanges)
      .values({
        userId: this.scope.userId,
        packType: p.packType,
        recordId: p.recordId,
        operation: p.operation,
        payload: p.payload,
        schemaVersion: p.schemaVersion,
        reason: p.reason,
        actorDetail: p.actorDetail,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("pending_changes insert returned no row");
    return toPendingEntity(row);
  }

  async findById(id: string): Promise<PendingChangeEntity | null> {
    if (!isUuid(id)) return null;
    const rows = await this.scope.tx
      .select()
      .from(pendingChanges)
      .where(and(this.mine, eq(pendingChanges.id, id)));
    return rows[0] ? toPendingEntity(rows[0]) : null;
  }

  async list(q: PendingListQuery): Promise<PendingChangeEntity[]> {
    const oldest = q.order === "oldest";
    const conds: SQL[] = [this.mine];
    if (q.status !== undefined) conds.push(eq(pendingChanges.status, q.status));
    if (q.packType !== undefined) conds.push(eq(pendingChanges.packType, q.packType));
    if (q.after !== undefined) {
      if (!isUuid(q.after)) return [];
      const cursor = await this.scope.tx
        .select({ seq: pendingChanges.seq })
        .from(pendingChanges)
        .where(and(this.mine, eq(pendingChanges.id, q.after)));
      const seq = cursor[0]?.seq;
      if (seq === undefined) return [];
      conds.push(oldest ? gt(pendingChanges.seq, seq) : lt(pendingChanges.seq, seq));
    }
    const rows = await this.scope.tx
      .select()
      .from(pendingChanges)
      .where(and(...conds))
      .orderBy(oldest ? asc(pendingChanges.seq) : desc(pendingChanges.seq))
      .limit(clampLimit(q.limit, REPO_LIMITS.pendingList));
    return rows.map(toPendingEntity);
  }

  async listPendingForRecord(recordId: string): Promise<PendingChangeEntity[]> {
    if (!isUuid(recordId)) return [];
    const rows = await this.scope.tx
      .select()
      .from(pendingChanges)
      .where(and(this.mine, eq(pendingChanges.recordId, recordId), eq(pendingChanges.status, "pending")))
      .orderBy(asc(pendingChanges.seq));
    return rows.map(toPendingEntity);
  }

  async resolve(
    id: string,
    status: Exclude<PendingStatus, "pending">,
    failure?: unknown,
  ): Promise<PendingChangeEntity> {
    if (!isUuid(id)) throw new RecordNotFoundError("Pending change", id);
    // Compare-and-set: only a row that is still 'pending' transitions. Concurrent resolvers block on
    // the row lock; the loser re-evaluates `status = 'pending'` after the winner commits, matches
    // nothing, and gets StaleStateError — a pending change can never be approved twice.
    const rows = await this.scope.tx
      .update(pendingChanges)
      .set({ status, failure: failure ?? null, resolvedAt: sql`clock_timestamp()` })
      .where(and(this.mine, eq(pendingChanges.id, id), eq(pendingChanges.status, "pending")))
      .returning();
    const row = rows[0];
    if (row) return toPendingEntity(row);
    const current = await this.findById(id);
    if (!current) throw new RecordNotFoundError("Pending change", id);
    throw new StaleStateError("Pending change", id, "pending", current.status);
  }

  async countPending(): Promise<number> {
    const rows = await this.scope.tx
      .select({ n: count() })
      .from(pendingChanges)
      .where(and(this.mine, eq(pendingChanges.status, "pending")));
    return Number(rows[0]?.n ?? 0);
  }
}
