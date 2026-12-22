import {
  clampLimit,
  type InboundLink,
  REPO_LIMITS,
  type RecordLinkEntity,
  type RecordLinkRepo,
  RecordNotFoundError,
} from "@core/domain";
import { and, desc, eq, inArray, or, type SQL } from "drizzle-orm";
import { sqlStateOf } from "../errors.ts";
import { recordLinks, records } from "../schema/app.ts";
import { toRecordEntity } from "./mappers.ts";
import type { TenantScope } from "./scope.ts";
import { isUuid } from "./util.ts";

type LinkRef = { path: string; toRecordId: string };

/**
 * The `record_links` index of one tenant (2026-12-11). Written only by the domain write path
 * (services/record-links.ts). Every query also filters by the bound user id; the composite FKs make
 * another tenant's record id fail exactly like an unknown one.
 */
export class DrizzleRecordLinkRepo implements RecordLinkRepo {
  constructor(private readonly scope: TenantScope) {}

  private own(...conditions: (SQL | undefined)[]): SQL | undefined {
    return and(eq(recordLinks.userId, this.scope.userId), ...conditions);
  }

  async add(fromRecordId: string, links: readonly LinkRef[], at: Date): Promise<void> {
    if (links.length === 0) return;
    for (const id of [fromRecordId, ...links.map((l) => l.toRecordId)]) {
      if (!isUuid(id)) throw new RecordNotFoundError("record", id);
    }
    try {
      await this.scope.tx
        .insert(recordLinks)
        .values(
          links.map((l) => ({
            userId: this.scope.userId,
            fromRecordId,
            toRecordId: l.toRecordId,
            path: l.path,
            createdAt: at,
          })),
        )
        .onConflictDoNothing();
    } catch (error) {
      // 23503: an end is not this tenant's record. The transaction is aborted; the caller rolls back.
      if (sqlStateOf(error) === "23503") throw new RecordNotFoundError("record", fromRecordId);
      throw error;
    }
  }

  async remove(fromRecordId: string, links: readonly LinkRef[]): Promise<void> {
    const valid = links.filter((l) => isUuid(l.toRecordId));
    if (!isUuid(fromRecordId) || valid.length === 0) return;
    await this.scope.tx
      .delete(recordLinks)
      .where(
        this.own(
          eq(recordLinks.fromRecordId, fromRecordId),
          or(
            ...valid.map((l) => and(eq(recordLinks.path, l.path), eq(recordLinks.toRecordId, l.toRecordId))),
          ),
        ),
      );
  }

  async listFrom(fromRecordId: string): Promise<RecordLinkEntity[]> {
    if (!isUuid(fromRecordId)) return [];
    return this.scope.tx
      .select({
        fromRecordId: recordLinks.fromRecordId,
        toRecordId: recordLinks.toRecordId,
        path: recordLinks.path,
        createdAt: recordLinks.createdAt,
      })
      .from(recordLinks)
      .where(this.own(eq(recordLinks.fromRecordId, fromRecordId)));
  }

  async listTouching(recordIds: readonly string[]): Promise<RecordLinkEntity[]> {
    const ids = [...new Set(recordIds.filter(isUuid))];
    if (ids.length === 0) return [];
    return this.scope.tx
      .select({
        fromRecordId: recordLinks.fromRecordId,
        toRecordId: recordLinks.toRecordId,
        path: recordLinks.path,
        createdAt: recordLinks.createdAt,
      })
      .from(recordLinks)
      .where(this.own(or(inArray(recordLinks.fromRecordId, ids), inArray(recordLinks.toRecordId, ids))))
      .orderBy(desc(recordLinks.createdAt), desc(recordLinks.fromRecordId));
  }

  async listInbound(
    toRecordId: string,
    limit?: number,
  ): Promise<{ items: InboundLink[]; truncated: boolean }> {
    if (!isUuid(toRecordId)) return { items: [], truncated: false };
    const n = clampLimit(limit, REPO_LIMITS.inboundLinks);
    // record_links_inbound_idx (user_id, to_record_id, created_at desc), then the records PK.
    const rows = await this.scope.tx
      .select({ record: records, path: recordLinks.path, linkedAt: recordLinks.createdAt })
      .from(recordLinks)
      .innerJoin(
        records,
        and(eq(records.id, recordLinks.fromRecordId), eq(records.userId, recordLinks.userId)),
      )
      .where(this.own(eq(recordLinks.toRecordId, toRecordId), eq(records.status, "active")))
      .orderBy(desc(recordLinks.createdAt), desc(records.id))
      .limit(n + 1);
    return {
      items: rows
        .slice(0, n)
        .map((r) => ({ record: toRecordEntity(r.record), path: r.path, linkedAt: r.linkedAt })),
      truncated: rows.length > n,
    };
  }
}
