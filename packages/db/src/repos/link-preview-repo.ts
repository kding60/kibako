import {
  type LinkPhotoState,
  type LinkPreviewEntity,
  type LinkPreviewRepo,
  type LinkPreviewStatus,
  RecordNotFoundError,
} from "@core/domain";
import { and, eq, gte, lt, ne, type SQL, sql } from "drizzle-orm";
import { linkFetchAttempts, linkPreviews } from "../schema/app.ts";
import type { TenantScope } from "./scope.ts";
import { isUuid } from "./util.ts";

type Row = typeof linkPreviews.$inferSelect;

const HOUR_MS = 60 * 60 * 1000;

function toEntity(r: Row): LinkPreviewEntity {
  return {
    id: r.id,
    userId: r.userId,
    recordId: r.recordId,
    url: r.url,
    status: r.status as LinkPreviewStatus, // CHECK-constrained
    failure: r.failure,
    title: r.title,
    siteName: r.siteName,
    description: r.description,
    finalUrl: r.finalUrl,
    imageUrl: r.imageUrl,
    photoState: r.photoState as LinkPhotoState, // CHECK-constrained
    imageMediaId: r.imageMediaId,
    attemptedAt: r.attemptedAt,
    fetchedAt: r.fetchedAt,
    createdAt: r.createdAt,
  };
}

/** Link previews of one tenant (spec 08 §2). Every query also filters by the bound user id. */
export class DrizzleLinkPreviewRepo implements LinkPreviewRepo {
  constructor(private readonly scope: TenantScope) {}

  private own(...conditions: (SQL | undefined)[]): SQL | undefined {
    return and(eq(linkPreviews.userId, this.scope.userId), ...conditions);
  }

  async find(recordId: string, url: string): Promise<LinkPreviewEntity | null> {
    if (!isUuid(recordId)) return null;
    const rows = await this.scope.tx
      .select()
      .from(linkPreviews)
      .where(this.own(eq(linkPreviews.recordId, recordId), eq(linkPreviews.url, url)));
    return rows[0] ? toEntity(rows[0]) : null;
  }

  async claim(recordId: string, url: string, at: Date): Promise<LinkPreviewEntity> {
    if (!isUuid(recordId)) throw new RecordNotFoundError("record", recordId);
    // The composite FK (record_id, user_id) rejects another tenant's record like an unknown one.
    const [row] = await this.scope.tx
      .insert(linkPreviews)
      .values({
        userId: this.scope.userId,
        recordId,
        url,
        status: "pending",
        photoState: "none",
        attemptedAt: at,
        createdAt: at,
      })
      .onConflictDoUpdate({
        target: [linkPreviews.userId, linkPreviews.recordId, linkPreviews.url],
        set: { status: "pending", failure: null, attemptedAt: at },
      })
      .returning();
    if (!row) throw new Error("link preview claim returned no row");
    return toEntity(row);
  }

  async update(id: string, p: Parameters<LinkPreviewRepo["update"]>[1]): Promise<LinkPreviewEntity> {
    if (!isUuid(id)) throw new RecordNotFoundError("link preview", id);
    const set = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
    if (Object.keys(set).length === 0) {
      const rows = await this.scope.tx
        .select()
        .from(linkPreviews)
        .where(this.own(eq(linkPreviews.id, id)));
      if (!rows[0]) throw new RecordNotFoundError("link preview", id);
      return toEntity(rows[0]);
    }
    const rows = await this.scope.tx
      .update(linkPreviews)
      .set(set)
      .where(this.own(eq(linkPreviews.id, id)))
      .returning();
    if (!rows[0]) throw new RecordNotFoundError("link preview", id);
    return toEntity(rows[0]);
  }

  async lockForFetch(): Promise<void> {
    // Transaction-scoped: released at commit/rollback. Keyed by tenant so users never wait on each other.
    await this.scope.tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`link-preview:${this.scope.userId}`}, 0))`,
    );
  }

  async recordAttempt(at: Date): Promise<void> {
    await this.scope.tx
      .delete(linkFetchAttempts)
      .where(
        and(
          eq(linkFetchAttempts.userId, this.scope.userId),
          lt(linkFetchAttempts.attemptedAt, new Date(at.getTime() - HOUR_MS)),
        ),
      );
    await this.scope.tx.insert(linkFetchAttempts).values({ userId: this.scope.userId, attemptedAt: at });
  }

  async countAttemptsSince(since: Date): Promise<number> {
    const [row] = await this.scope.tx
      .select({ n: sql<number>`count(*)::int` })
      .from(linkFetchAttempts)
      .where(and(eq(linkFetchAttempts.userId, this.scope.userId), gte(linkFetchAttempts.attemptedAt, since)));
    return row?.n ?? 0;
  }

  async pruneOtherUrls(recordId: string, keepUrl: string | null, before: Date): Promise<number> {
    if (!isUuid(recordId)) return 0;
    const rows = await this.scope.tx
      .delete(linkPreviews)
      .where(
        this.own(
          eq(linkPreviews.recordId, recordId),
          keepUrl === null ? undefined : ne(linkPreviews.url, keepUrl),
          lt(linkPreviews.attemptedAt, before),
        ),
      )
      .returning({ id: linkPreviews.id });
    return rows.length;
  }
}
