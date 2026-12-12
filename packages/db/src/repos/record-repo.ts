import {
  clampLimit,
  IdConflictError,
  type JsonObject,
  REPO_LIMITS,
  type RecordEntity,
  RecordNotFoundError,
  type RecordRepo,
  type RecordStatus,
  type SearchQuery,
  SUBSTRING_MATCH_SCORE,
} from "@core/domain";
import { and, desc, eq, getTableColumns, inArray, type SQL, sql } from "drizzle-orm";
import { constraintOf, sqlStateOf } from "../errors.ts";
import { recordLinks, records } from "../schema/app.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import { toRecordEntity } from "./mappers.ts";
import type { TenantScope } from "./scope.ts";
import { escapeLike, isUuid, JS_TRIM_REGEX } from "./util.ts";

/** Substring-only (ILIKE) matches score exactly this; word matches 0.1 + clamp(ts_rank, (0, 1]). */
const SUBSTRING_SCORE = sql.raw(String(SUBSTRING_MATCH_SCORE));

/** Postgres equivalent of JS `s.trim().toLowerCase()` (case folding: ASCII-exact, else DB locale). */
const jsTrimLower = (value: SQL) => sql`lower(regexp_replace(${value}, ${JS_TRIM_REGEX}, '', 'g'))`;

const updatedAtUtc = sql<string>`to_char(${records.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export class DrizzleRecordRepo implements RecordRepo {
  constructor(private readonly scope: TenantScope) {}

  private get mine(): SQL {
    return eq(records.userId, this.scope.userId);
  }

  async findById(id: string): Promise<RecordEntity | null> {
    if (!isUuid(id)) return null;
    const rows = await this.scope.tx
      .select()
      .from(records)
      .where(and(this.mine, eq(records.id, id)));
    return rows[0] ? toRecordEntity(rows[0]) : null;
  }

  /** `SELECT … FOR UPDATE`: the row stays locked until the tenant transaction ends. */
  async lockById(id: string): Promise<RecordEntity | null> {
    if (!isUuid(id)) return null;
    const rows = await this.scope.tx
      .select()
      .from(records)
      .where(and(this.mine, eq(records.id, id)))
      .for("update");
    return rows[0] ? toRecordEntity(rows[0]) : null;
  }

  async findByIds(ids: readonly string[]): Promise<RecordEntity[]> {
    const valid = [...new Set(ids.filter(isUuid))];
    if (valid.length === 0) return [];
    const rows = await this.scope.tx
      .select()
      .from(records)
      .where(and(this.mine, inArray(records.id, valid)));
    return rows.map(toRecordEntity);
  }

  async findByIdentity(packType: string, fields: Record<string, string>): Promise<RecordEntity[]> {
    const entries = Object.entries(fields);
    // No identity fields → nothing can be a duplicate.
    if (entries.length === 0) return [];
    // Only JSON strings match: `->>` would also render numbers/booleans/arrays as text.
    const fieldConds = entries.map(
      ([key, value]) =>
        sql`(jsonb_typeof(${records.data} -> ${key}) = 'string' and ${jsTrimLower(sql`${records.data} ->> ${key}`)} = ${value.trim().toLowerCase()})`,
    );
    const rows = await this.scope.tx
      .select()
      .from(records)
      .where(and(this.mine, eq(records.packType, packType), eq(records.status, "active"), ...fieldConds))
      .orderBy(desc(records.updatedAt), desc(records.id));
    return rows.map(toRecordEntity);
  }

  async insert(r: {
    id?: string;
    packType: string;
    schemaVersion: number;
    data: JsonObject;
    searchText: string;
  }): Promise<RecordEntity> {
    if (r.id !== undefined && !isUuid(r.id)) throw new TypeError("records.insert: id must be a UUID");
    let rows: Array<typeof records.$inferSelect>;
    try {
      rows = await this.scope.tx
        .insert(records)
        .values({
          ...(r.id === undefined ? {} : { id: r.id }),
          userId: this.scope.userId,
          packType: r.packType,
          schemaVersion: r.schemaVersion,
          data: r.data,
          searchText: r.searchText,
        })
        .returning();
    } catch (error) {
      // A taken id — own or another tenant's (the PK is global; RLS does not hide unique
      // violations). Same error either way, so this is not an existence oracle. The Postgres
      // transaction is aborted now; the caller must let this propagate.
      if (sqlStateOf(error) === "23505" && isIdConstraint(constraintOf(error))) throw new IdConflictError();
      throw error;
    }
    const row = rows[0];
    if (!row) throw new Error("records insert returned no row");
    return toRecordEntity(row);
  }

  async update(
    id: string,
    p: { data?: JsonObject; status?: RecordStatus; schemaVersion?: number; searchText?: string },
  ): Promise<RecordEntity> {
    if (!isUuid(id)) throw new RecordNotFoundError("Record", id);
    const rows = await this.scope.tx
      .update(records)
      .set({
        ...(p.data === undefined ? {} : { data: p.data }),
        ...(p.status === undefined ? {} : { status: p.status }),
        ...(p.schemaVersion === undefined ? {} : { schemaVersion: p.schemaVersion }),
        ...(p.searchText === undefined ? {} : { searchText: p.searchText }),
        // clock_timestamp (not now()): strictly increases within one transaction.
        updatedAt: sql`clock_timestamp()`,
      })
      .where(and(this.mine, eq(records.id, id)))
      .returning();
    const row = rows[0];
    if (!row) throw new RecordNotFoundError("Record", id);
    return toRecordEntity(row);
  }

  async search(q: SearchQuery): Promise<Array<RecordEntity & { score: number }>> {
    const statuses: RecordStatus[] = q.statuses && q.statuses.length > 0 ? q.statuses : ["active"];
    const conds: SQL[] = [this.mine, inArray(records.status, statuses)];
    if (q.packType !== undefined) conds.push(eq(records.packType, q.packType));
    const contains = containment(q.filters);
    if (contains) conds.push(contains);
    if (q.linkedTo !== undefined) {
      if (!isUuid(q.linkedTo)) return [];
      // Probes record_links' primary key (user_id, from_record_id, …) per candidate row.
      conds.push(
        sql`exists (select 1 from ${recordLinks} where ${recordLinks.userId} = ${this.scope.userId} and ${recordLinks.fromRecordId} = ${records.id} and ${recordLinks.toRecordId} = ${q.linkedTo})`,
      );
    }

    let score: SQL<number> = sql<number>`0::float8`;
    const text = q.text?.trim() ?? "";
    if (text !== "") {
      const tsv = sql`to_tsvector('simple', ${records.searchText})`;
      // websearch_to_tsquery: plain words are ANDed. Its operator syntax (OR, -x, "…") is NOT part of
      // the port contract (the in-memory adapter does not emulate it); services must not rely on it.
      const tsq = sql`websearch_to_tsquery('simple', ${text})`;
      const fts = sql`${tsv} @@ ${tsq}`;
      conds.push(sql`(${fts} or ${records.searchText} ilike ${`%${escapeLike(text)}%`})`);
      // No GIN FTS index on purpose: an `fts OR ilike` predicate cannot use one (see schema/app.ts).
      score = sql<number>`(case when ${fts} then ${SUBSTRING_SCORE} + least(1, greatest(ts_rank(${tsv}, ${tsq}), 1e-6)) else ${SUBSTRING_SCORE} end)::float8`;
    }

    const rows = await this.scope.tx
      .select({ ...getTableColumns(records), score })
      .from(records)
      .where(and(...conds))
      .orderBy(desc(score), desc(records.updatedAt), desc(records.id))
      .limit(clampLimit(q.limit, REPO_LIMITS.search));
    return rows.map(({ score: s, ...row }) => ({ ...toRecordEntity(row), score: Number(s) }));
  }

  async list(q: {
    packType: string;
    status?: RecordStatus;
    limit?: number;
    cursor?: string;
    filters?: JsonObject;
  }): Promise<{ items: RecordEntity[]; nextCursor: string | null }> {
    const limit = clampLimit(q.limit, REPO_LIMITS.recordsList);
    const conds: SQL[] = [this.mine, eq(records.packType, q.packType)];
    if (q.status !== undefined) conds.push(eq(records.status, q.status));
    const contains = containment(q.filters);
    if (contains) conds.push(contains);
    if (q.cursor !== undefined && q.cursor !== "") {
      const c = decodeCursor(q.cursor);
      conds.push(sql`(${records.updatedAt}, ${records.id}) < (${c.updatedAt}::timestamptz, ${c.id}::uuid)`);
    }
    const rows = await this.scope.tx
      .select({ ...getTableColumns(records), cursorTs: updatedAtUtc })
      .from(records)
      .where(and(...conds))
      .orderBy(desc(records.updatedAt), desc(records.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor =
      rows.length > limit && last ? encodeCursor({ updatedAt: last.cursorTs, id: last.id }) : null;
    return { items: page.map(({ cursorTs: _ts, ...row }) => toRecordEntity(row)), nextCursor };
  }

  async listActive(q: {
    packType: string;
    limit?: number;
    filters?: JsonObject;
  }): Promise<{ items: RecordEntity[]; truncated: boolean }> {
    const limit = clampLimit(q.limit, REPO_LIMITS.activeRecords);
    const rows = await this.scope.tx
      .select()
      .from(records)
      .where(
        and(
          this.mine,
          eq(records.packType, q.packType),
          eq(records.status, "active"),
          containment(q.filters),
        ),
      )
      .orderBy(desc(records.updatedAt), desc(records.id))
      .limit(limit + 1);
    return { items: rows.slice(0, limit).map(toRecordEntity), truncated: rows.length > limit };
  }

  async countsByPack(): Promise<Record<string, number>> {
    const rows = await this.scope.tx
      .select({ packType: records.packType, n: sql<number>`count(*)::int` })
      .from(records)
      .where(and(this.mine, eq(records.status, "active")))
      .groupBy(records.packType);
    return Object.fromEntries(rows.map((r) => [r.packType, Number(r.n)]));
  }
}

/** `data @> filters` (top-level JSONB containment), or nothing when there are no filters. */
function containment(filters: JsonObject | undefined): SQL | undefined {
  if (filters === undefined || Object.keys(filters).length === 0) return undefined;
  return sql`${records.data} @> ${JSON.stringify(filters)}::jsonb`;
}

/** The records primary key (or the composite unique that also starts with id). */
function isIdConstraint(name: string | undefined): boolean {
  // Some drivers do not report the constraint name; on an INSERT into records any 23505 is the id.
  return name === undefined || name === "records_pkey" || name === "records_id_user_id_unique";
}
