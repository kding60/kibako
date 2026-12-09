import {
  type MediaEntity,
  type MediaGcCutoffs,
  type MediaRepo,
  type MediaStatus,
  type MediaUsageTotals,
  RecordNotFoundError,
} from "@core/domain";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { media } from "../schema/app.ts";
import type { TenantScope } from "./scope.ts";
import { isUuid } from "./util.ts";

type MediaRow = typeof media.$inferSelect;

function toMediaEntity(r: MediaRow): MediaEntity {
  return {
    id: r.id,
    userId: r.userId,
    recordId: r.recordId,
    status: r.status as MediaStatus, // CHECK-constrained
    keys: { s: r.keySmall, m: r.keyMedium, l: r.keyLarge },
    contentType: r.contentType,
    bytes: r.bytes,
    width: r.width,
    height: r.height,
    createdAt: r.createdAt,
    attachedAt: r.attachedAt,
    detachedAt: r.detachedAt,
  };
}

/** The GC predicate (spec 07 §4.6): listed by listGcCandidates, re-checked by markCollectable. */
function collectable(c: MediaGcCutoffs): SQL | undefined {
  return or(
    // Objectless `deleting` rows (0 bytes) are not candidates: `removeObjectless` drops them in bulk.
    and(eq(media.status, "deleting"), gt(media.bytes, 0)),
    and(isNull(media.attachedAt), lt(media.createdAt, c.uploadsBefore)),
    and(eq(media.status, "ready"), isNotNull(media.detachedAt), lt(media.detachedAt, c.detachedBefore)),
  );
}

/** Uploaded photos of one tenant (spec 07 §3). Every query also filters by the bound user id. */
export class DrizzleMediaRepo implements MediaRepo {
  constructor(private readonly scope: TenantScope) {}

  private own(...conditions: (SQL | undefined)[]): SQL | undefined {
    return and(eq(media.userId, this.scope.userId), ...conditions);
  }

  private ownIds(ids: readonly string[]): SQL | undefined {
    return this.own(inArray(media.id, ids.filter(isUuid)));
  }

  async insert(m: Parameters<MediaRepo["insert"]>[0]): Promise<MediaEntity> {
    const [row] = await this.scope.tx
      .insert(media)
      .values({
        id: m.id,
        userId: this.scope.userId,
        status: "uploading",
        keySmall: m.keys.s,
        keyMedium: m.keys.m,
        keyLarge: m.keys.l,
        contentType: m.contentType,
        bytes: m.bytes,
        width: m.width,
        height: m.height,
        createdAt: m.createdAt,
      })
      .returning();
    if (!row) throw new Error("media insert returned no row");
    return toMediaEntity(row);
  }

  async findById(id: string): Promise<MediaEntity | null> {
    if (!isUuid(id)) return null;
    const rows = await this.scope.tx
      .select()
      .from(media)
      .where(this.own(eq(media.id, id)));
    return rows[0] ? toMediaEntity(rows[0]) : null;
  }

  async recordProcessed(
    id: string,
    p: { contentType: string; bytes: number; width: number; height: number },
  ): Promise<void> {
    if (!isUuid(id)) throw new RecordNotFoundError("media", id);
    const rows = await this.scope.tx
      .update(media)
      .set({ contentType: p.contentType, bytes: p.bytes, width: p.width, height: p.height })
      .where(this.own(eq(media.id, id), eq(media.status, "uploading")))
      .returning({ id: media.id });
    if (rows.length === 0) throw new RecordNotFoundError("media", id);
  }

  async markReady(id: string): Promise<void> {
    if (!isUuid(id)) throw new RecordNotFoundError("media", id);
    const rows = await this.scope.tx
      .update(media)
      .set({ status: "ready" })
      .where(this.own(eq(media.id, id), eq(media.status, "uploading")))
      .returning({ id: media.id });
    if (rows.length === 0) throw new RecordNotFoundError("media", id);
  }

  async attach(id: string, recordId: string, at: Date): Promise<boolean> {
    if (!isUuid(id) || !isUuid(recordId)) return false;
    // One statement: the condition is re-checked on the row's latest version after any concurrent
    // writer (GC marking it `deleting`, another record attaching it) commits.
    const rows = await this.scope.tx
      .update(media)
      .set({
        recordId: sql`coalesce(${media.recordId}, ${recordId}::uuid)`,
        attachedAt: sql`coalesce(${media.attachedAt}, ${at.toISOString()}::timestamptz)`,
        detachedAt: null,
      })
      .where(
        this.own(
          eq(media.id, id),
          eq(media.status, "ready"),
          or(isNull(media.recordId), eq(media.recordId, recordId)),
        ),
      )
      .returning({ id: media.id });
    return rows.length > 0;
  }

  async detach(id: string, at: Date): Promise<void> {
    if (!isUuid(id)) return;
    await this.scope.tx
      .update(media)
      .set({ detachedAt: at })
      .where(this.own(eq(media.id, id), eq(media.status, "ready"), isNotNull(media.attachedAt)));
  }

  async markDeleting(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.scope.tx.update(media).set({ status: "deleting" }).where(this.ownIds(ids));
  }

  async markCollectable(ids: readonly string[], cutoffs: MediaGcCutoffs): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.scope.tx
      .update(media)
      .set({ status: "deleting" })
      .where(and(this.ownIds(ids), collectable(cutoffs)))
      .returning({ id: media.id });
    return rows.map((r) => r.id);
  }

  async markObjectless(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.scope.tx.update(media).set({ status: "deleting", bytes: 0 }).where(this.ownIds(ids));
  }

  async removeObjectless(before: Date): Promise<number> {
    const rows = await this.scope.tx
      .delete(media)
      .where(this.own(eq(media.status, "deleting"), eq(media.bytes, 0), lt(media.createdAt, before)))
      .returning({ id: media.id });
    return rows.length;
  }

  async remove(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.scope.tx.delete(media).where(this.ownIds(ids));
  }

  async usage(): Promise<MediaUsageTotals> {
    const [row] = await this.scope.tx
      .select({
        usedBytes: sql<string>`coalesce(sum(${media.bytes}) filter (where ${media.detachedAt} is null), 0)`,
        usedCount: sql<number>`(count(*) filter (where ${media.detachedAt} is null))::int`,
        heldBytes: sql<string>`coalesce(sum(${media.bytes}) filter (where ${media.detachedAt} is not null), 0)`,
        heldCount: sql<number>`(count(*) filter (where ${media.detachedAt} is not null))::int`,
        oldest: sql<string | null>`min(${media.detachedAt})`,
        unsavedBytes: sql<string>`coalesce(sum(${media.bytes}) filter (where ${media.attachedAt} is null), 0)`,
        unsavedCount: sql<number>`(count(*) filter (where ${media.attachedAt} is null))::int`,
      })
      .from(media)
      .where(this.own(ne(media.status, "deleting")));
    return {
      usedBytes: Number(row?.usedBytes ?? 0),
      usedCount: Number(row?.usedCount ?? 0),
      heldBytes: Number(row?.heldBytes ?? 0),
      heldCount: Number(row?.heldCount ?? 0),
      oldestDetachedAt: row?.oldest ? new Date(row.oldest) : null,
      unsavedBytes: Number(row?.unsavedBytes ?? 0),
      unsavedCount: Number(row?.unsavedCount ?? 0),
    };
  }

  async countCreatedSince(since: Date): Promise<number> {
    const [row] = await this.scope.tx
      .select({ n: sql<number>`count(*)::int` })
      .from(media)
      .where(this.own(gte(media.createdAt, since)));
    return Number(row?.n ?? 0);
  }

  async lockForUpload(): Promise<void> {
    // Transaction-scoped: released at commit/rollback. Keyed by tenant so users never wait on each other.
    await this.scope.tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`media-upload:${this.scope.userId}`}, 0))`,
    );
  }

  async listLargestInUse(limit: number): Promise<MediaEntity[]> {
    const n = Math.min(Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : 10)), 50);
    const rows = await this.scope.tx
      .select()
      .from(media)
      .where(this.own(eq(media.status, "ready"), isNotNull(media.attachedAt), isNull(media.detachedAt)))
      .orderBy(desc(media.bytes), desc(media.createdAt), desc(media.id))
      .limit(n);
    return rows.map(toMediaEntity);
  }

  async listGcCandidates(q: MediaGcCutoffs & { limit: number }): Promise<MediaEntity[]> {
    const n = Math.max(1, Math.trunc(Number.isFinite(q.limit) ? q.limit : 1));
    const rows = await this.scope.tx
      .select()
      .from(media)
      .where(this.own(collectable(q)))
      .orderBy(asc(media.createdAt), asc(media.id))
      .limit(n);
    return rows.map(toMediaEntity);
  }

  async listAll(): Promise<MediaEntity[]> {
    const rows = await this.scope.tx
      .select()
      .from(media)
      .where(this.own())
      .orderBy(desc(media.createdAt), desc(media.id));
    return rows.map(toMediaEntity);
  }
}
