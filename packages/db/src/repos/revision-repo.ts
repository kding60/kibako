import {
  clampLimit,
  REPO_LIMITS,
  type RevisionEntity,
  type RevisionInsert,
  type RevisionRepo,
} from "@core/domain";
import { and, count, desc, eq, gt, type SQL } from "drizzle-orm";
import { recordRevisions } from "../schema/app.ts";
import { toRevisionEntity } from "./mappers.ts";
import type { TenantScope } from "./scope.ts";
import { isUuid } from "./util.ts";

/**
 * Append-only (app_user has no UPDATE/DELETE grant). Always ordered by `seq`, never created_at.
 * `recordId` / `revertsRevisionId` are checked by composite FKs that include user_id, so another
 * tenant's ids fail with 23503 exactly like random ids (no existence oracle).
 */
export class DrizzleRevisionRepo implements RevisionRepo {
  constructor(private readonly scope: TenantScope) {}

  private get mine(): SQL {
    return eq(recordRevisions.userId, this.scope.userId);
  }

  async insert(r: RevisionInsert): Promise<RevisionEntity> {
    const rows = await this.scope.tx
      .insert(recordRevisions)
      .values({
        recordId: r.recordId,
        userId: this.scope.userId,
        packType: r.packType,
        operation: r.operation,
        schemaVersion: r.schemaVersion,
        previousData: r.previousData,
        newData: r.newData,
        previousStatus: r.previousStatus,
        newStatus: r.newStatus,
        actor: r.actor,
        actorDetail: r.actorDetail,
        revertsRevisionId: r.revertsRevisionId,
        approvedVia: r.approvedVia ?? null,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("record_revisions insert returned no row");
    return toRevisionEntity(row);
  }

  async listForRecord(recordId: string, limit?: number): Promise<RevisionEntity[]> {
    if (!isUuid(recordId)) return [];
    const rows = await this.scope.tx
      .select()
      .from(recordRevisions)
      .where(and(this.mine, eq(recordRevisions.recordId, recordId)))
      .orderBy(desc(recordRevisions.seq))
      .limit(clampLimit(limit, REPO_LIMITS.revisionsForRecord));
    return rows.map(toRevisionEntity);
  }

  async latestForRecord(recordId: string): Promise<RevisionEntity | null> {
    const [latest] = await this.listForRecord(recordId, 1);
    return latest ?? null;
  }

  async countForRecord(recordId: string, afterSeq?: number): Promise<number> {
    if (!isUuid(recordId)) return 0;
    const conds: SQL[] = [this.mine, eq(recordRevisions.recordId, recordId)];
    if (afterSeq !== undefined) conds.push(gt(recordRevisions.seq, afterSeq));
    const rows = await this.scope.tx
      .select({ n: count() })
      .from(recordRevisions)
      .where(and(...conds));
    return Number(rows[0]?.n ?? 0);
  }

  async findById(id: string): Promise<RevisionEntity | null> {
    if (!isUuid(id)) return null;
    const rows = await this.scope.tx
      .select()
      .from(recordRevisions)
      .where(and(this.mine, eq(recordRevisions.id, id)));
    return rows[0] ? toRevisionEntity(rows[0]) : null;
  }

  async listRecent(limit?: number): Promise<RevisionEntity[]> {
    const rows = await this.scope.tx
      .select()
      .from(recordRevisions)
      .where(this.mine)
      .orderBy(desc(recordRevisions.seq))
      .limit(clampLimit(limit, REPO_LIMITS.revisionsRecent));
    return rows.map(toRevisionEntity);
  }
}
