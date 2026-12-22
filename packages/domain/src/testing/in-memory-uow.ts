// In-memory UnitOfWork with the same observable semantics as the Drizzle adapter (spec 03 §1).
// Used for fast service unit tests; kept honest by repoContractTests, which runs against both.
// One difference it does NOT emulate: on Postgres any SQL error aborts the whole transaction, so code
// that catches a repo error inside `forTenant` and carries on passes here and fails on Postgres.
import { IdConflictError, InvalidCursorError, RecordNotFoundError, StaleStateError } from "../errors.ts";
import {
  type Clock,
  type CoverEntity,
  type CoverRepo,
  clampLimit,
  DEFAULT_USER_SETTINGS,
  type IdGenerator,
  type JsonObject,
  type LinkPreviewEntity,
  type LinkPreviewRepo,
  type MediaEntity,
  type MediaGcCutoffs,
  type MediaRepo,
  type PackSetting,
  type PackSettingsRepo,
  type PendingChangeEntity,
  type PendingChangeRepo,
  REPO_LIMITS,
  type RecordEntity,
  type RecordLinkEntity,
  type RecordLinkRepo,
  type RecordRepo,
  type RevisionEntity,
  type RevisionRepo,
  SUBSTRING_MATCH_SCORE,
  type TenantRepos,
  type UnitOfWork,
  type UserSettings,
  type UserSettingsRepo,
  type ViewConfigRepo,
} from "../ports.ts";
import { randomIds, systemClock } from "./helpers.ts";
import { jsonContains } from "./json-contains.ts";

interface StoredRecord extends RecordEntity {
  searchText: string;
}

interface StoredPending extends PendingChangeEntity {
  order: number;
}

interface State {
  records: Map<string, StoredRecord>;
  revisions: RevisionEntity[];
  pending: Map<string, StoredPending>;
  viewConfigs: Map<string, unknown>;
  packSettings: Map<string, PackSetting>;
  userSettings: Map<string, UserSettings>;
  media: Map<string, MediaEntity>;
  linkPreviews: Map<string, LinkPreviewEntity>;
  covers: Map<string, CoverEntity>;
  links: Array<RecordLinkEntity & { userId: string }>;
  linkFetchAttempts: Array<{ userId: string; at: Date }>;
}

function copy<T>(value: T): T {
  return structuredClone(value);
}

function emptyState(): State {
  return {
    records: new Map(),
    revisions: [],
    pending: new Map(),
    viewConfigs: new Map(),
    packSettings: new Map(),
    userSettings: new Map(),
    media: new Map(),
    linkPreviews: new Map(),
    covers: new Map(),
    links: [],
    linkFetchAttempts: [],
  };
}

const tenantKey = (userId: string, packType: string) => `${userId}\u0000${packType}`;

function toRecord(stored: StoredRecord): RecordEntity {
  const { searchText: _searchText, ...record } = stored;
  return copy(record);
}

function toPending(stored: StoredPending): PendingChangeEntity {
  const { order: _order, ...pending } = stored;
  return copy(pending);
}

function byUpdatedDesc(a: RecordEntity, b: RecordEntity): number {
  const d = b.updatedAt.getTime() - a.updatedAt.getTime();
  if (d !== 0) return d;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Lower-cased words: runs of letters/digits (approximates Postgres' `simple` text-search parser). */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Emulates the Drizzle adapter's scoring (see RecordRepo.search): every query token present as a
 * whole word → 0.1 + r with r in (0, 1], growing with occurrences (like ts_rank); otherwise a
 * case-insensitive substring match → exactly 0.1; otherwise 0 (no match).
 */
function textScore(searchText: string, text: string): number {
  const tokens = [...new Set(words(text))];
  const counts = new Map<string, number>();
  for (const w of words(searchText)) counts.set(w, (counts.get(w) ?? 0) + 1);
  if (tokens.length > 0 && tokens.every((t) => counts.has(t))) {
    const occurrences = tokens.reduce((n, t) => n + (counts.get(t) ?? 0), 0);
    return SUBSTRING_MATCH_SCORE + Math.min(1, occurrences / (10 * tokens.length));
  }
  return searchText.toLowerCase().includes(text.toLowerCase()) ? SUBSTRING_MATCH_SCORE : 0;
}

// Same opaque format as the Drizzle adapter: base64url(JSON [updatedAt "YYYY-MM-DDTHH:MM:SS.ffffffZ", uuid]).
const CURSOR_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function encodeCursor(r: RecordEntity): string {
  const ts = `${r.updatedAt.toISOString().slice(0, -1)}000Z`;
  return Buffer.from(JSON.stringify([ts, r.id]), "utf8").toString("base64url");
}

function decodeCursor(cursor: string): { time: number; id: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new InvalidCursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) throw new InvalidCursorError();
  const [ts, id] = parsed as unknown[];
  if (typeof ts !== "string" || !CURSOR_TS_RE.test(ts)) throw new InvalidCursorError();
  if (typeof id !== "string" || !UUID_RE.test(id)) throw new InvalidCursorError();
  const ms = `${ts.slice(0, 23)}Z`;
  const time = Date.parse(ms);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== ms) throw new InvalidCursorError();
  return { time, id };
}

export interface InMemoryUnitOfWorkOptions {
  clock?: Clock;
  ids?: IdGenerator;
}

/**
 * - Every repo is bound to the tenant passed to `forTenant`; rows of other tenants are invisible.
 * - `forTenant` calls are serialized (like one connection); do not nest them.
 * - If `fn` throws, all changes made inside it are rolled back (snapshot restore) and the error rethrown.
 *   Like a Postgres sequence, revision `seq` is never reused after a rollback.
 * - Repos throw if used after their `forTenant` callback has settled.
 * - Entities are copied in and out, so callers can never mutate stored state by reference.
 */
export class InMemoryUnitOfWork implements UnitOfWork {
  private state: State = emptyState();
  private seq = 0;
  private order = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly clock: Clock;
  private readonly ids: IdGenerator;

  constructor(options: InMemoryUnitOfWorkOptions = {}) {
    this.clock = options.clock ?? systemClock;
    this.ids = options.ids ?? randomIds;
  }

  forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
    if (typeof userId !== "string" || userId.length === 0) {
      return Promise.reject(new Error("forTenant requires a non-empty userId"));
    }
    const run = async (): Promise<T> => {
      const snapshot = copy(this.state);
      const tx = { open: true };
      try {
        return await fn(this.repos(userId, tx));
      } catch (error) {
        this.state = snapshot;
        throw error;
      } finally {
        tx.open = false;
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private repos(userId: string, tx: { open: boolean }): TenantRepos {
    const guard = <R extends object>(repo: R): R =>
      new Proxy(repo, {
        get(target, prop, receiver) {
          const value: unknown = Reflect.get(target, prop, receiver);
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            if (!tx.open) throw new Error("Repository used outside its forTenant transaction");
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
    return {
      records: guard(this.recordRepo(userId)),
      revisions: guard(this.revisionRepo(userId)),
      pending: guard(this.pendingRepo(userId)),
      viewConfigs: guard(this.viewConfigRepo(userId)),
      packSettings: guard(this.packSettingsRepo(userId)),
      userSettings: guard(this.userSettingsRepo(userId)),
      media: guard(this.mediaRepo(userId)),
      linkPreviews: guard(this.linkPreviewRepo(userId)),
      covers: guard(this.coverRepo(userId)),
      links: guard(this.linkRepo(userId)),
    };
  }

  private recordRepo(userId: string): RecordRepo {
    const own = () => [...this.state.records.values()].filter((r) => r.userId === userId);
    return {
      findById: async (id) => {
        const r = this.state.records.get(id);
        return r && r.userId === userId ? toRecord(r) : null;
      },
      // forTenant calls are serialized, so a transaction already has exclusive access: no lock needed.
      lockById: async (id) => {
        const r = this.state.records.get(id);
        return r && r.userId === userId ? toRecord(r) : null;
      },
      findByIds: async (ids) => {
        const out = new Map<string, RecordEntity>();
        for (const id of ids) {
          const r = this.state.records.get(id);
          if (r && r.userId === userId) out.set(id, toRecord(r));
        }
        return [...out.values()];
      },
      findByIdentity: async (packType, fields) => {
        const wanted = Object.entries(fields).map(([k, v]) => [k, v.trim().toLowerCase()] as const);
        if (wanted.length === 0) return [];
        return own()
          .filter(
            (r) =>
              r.packType === packType &&
              r.status === "active" &&
              wanted.every(([k, v]) => {
                const actual = r.data[k];
                return typeof actual === "string" && actual.trim().toLowerCase() === v;
              }),
          )
          .sort(byUpdatedDesc)
          .map(toRecord);
      },
      insert: async (input) => {
        const id = input.id ?? this.ids.uuid();
        if (this.state.records.has(id)) throw new IdConflictError();
        const now = this.clock.now();
        const stored: StoredRecord = {
          id,
          userId,
          packType: input.packType,
          schemaVersion: input.schemaVersion,
          status: "active",
          data: copy(input.data),
          searchText: input.searchText,
          createdAt: now,
          updatedAt: now,
        };
        this.state.records.set(id, stored);
        return toRecord(stored);
      },
      update: async (id, patch) => {
        const r = this.state.records.get(id);
        if (!r || r.userId !== userId) throw new RecordNotFoundError("Record", id);
        if (patch.data !== undefined) r.data = copy(patch.data);
        if (patch.status !== undefined) r.status = patch.status;
        if (patch.schemaVersion !== undefined) r.schemaVersion = patch.schemaVersion;
        if (patch.searchText !== undefined) r.searchText = patch.searchText;
        r.updatedAt = this.clock.now();
        return toRecord(r);
      },
      search: async (q) => {
        const statuses = q.statuses && q.statuses.length > 0 ? q.statuses : ["active"];
        const text = q.text?.trim() ?? "";
        const filters: JsonObject = q.filters ?? {};
        return own()
          .filter((r) => statuses.includes(r.status))
          .filter((r) => q.packType === undefined || r.packType === q.packType)
          .filter((r) => jsonContains(r.data, filters))
          .filter(
            (r) =>
              q.linkedTo === undefined ||
              this.state.links.some(
                (l) => l.userId === userId && l.fromRecordId === r.id && l.toRecordId === q.linkedTo,
              ),
          )
          .map((r) => ({ r, score: text ? textScore(r.searchText, text) : 0 }))
          .filter(({ score }) => !text || score > 0)
          .sort((a, b) => b.score - a.score || byUpdatedDesc(a.r, b.r))
          .slice(0, clampLimit(q.limit, REPO_LIMITS.search))
          .map(({ r, score }) => ({ ...toRecord(r), score }));
      },
      list: async (q) => {
        const limit = clampLimit(q.limit, REPO_LIMITS.recordsList);
        const after = q.cursor ? decodeCursor(q.cursor) : null;
        const rows = own()
          .filter((r) => r.packType === q.packType && (q.status === undefined || r.status === q.status))
          .filter((r) => jsonContains(r.data, q.filters ?? {}))
          .sort(byUpdatedDesc)
          .filter((r) => {
            if (!after) return true;
            const t = r.updatedAt.getTime();
            return t < after.time || (t === after.time && r.id < after.id);
          });
        const items = rows.slice(0, limit).map(toRecord);
        const last = items[items.length - 1];
        return { items, nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
      },
      listActive: async (q) => {
        const limit = clampLimit(q.limit, REPO_LIMITS.activeRecords);
        const rows = own()
          .filter((r) => r.packType === q.packType && r.status === "active")
          .filter((r) => jsonContains(r.data, q.filters ?? {}))
          .sort(byUpdatedDesc);
        return { items: rows.slice(0, limit).map(toRecord), truncated: rows.length > limit };
      },
      countsByPack: async () => {
        const counts: Record<string, number> = {};
        for (const r of own()) {
          if (r.status === "active") counts[r.packType] = (counts[r.packType] ?? 0) + 1;
        }
        return counts;
      },
    };
  }

  private revisionRepo(userId: string): RevisionRepo {
    const own = () => this.state.revisions.filter((r) => r.userId === userId).sort((a, b) => b.seq - a.seq);
    return {
      insert: async (input) => {
        const revision: RevisionEntity = {
          ...copy(input),
          approvedVia: input.approvedVia ?? null,
          id: this.ids.uuid(),
          seq: ++this.seq,
          userId,
          createdAt: this.clock.now(),
        };
        this.state.revisions.push(revision);
        return copy(revision);
      },
      listForRecord: async (recordId, limit) =>
        own()
          .filter((r) => r.recordId === recordId)
          .slice(0, clampLimit(limit, REPO_LIMITS.revisionsForRecord))
          .map(copy),
      countForRecord: async (recordId, afterSeq) =>
        own().filter((r) => r.recordId === recordId && (afterSeq === undefined || r.seq > afterSeq)).length,
      latestForRecord: async (recordId) => {
        const latest = own().find((r) => r.recordId === recordId);
        return latest ? copy(latest) : null;
      },
      findById: async (id) => {
        const r = this.state.revisions.find((x) => x.id === id && x.userId === userId);
        return r ? copy(r) : null;
      },
      listRecent: async (limit) => own().slice(0, clampLimit(limit, REPO_LIMITS.revisionsRecent)).map(copy),
    };
  }

  private pendingRepo(userId: string): PendingChangeRepo {
    const own = () => [...this.state.pending.values()].filter((p) => p.userId === userId);
    // Insertion order (the Drizzle adapter orders by an identity `seq`), never by clock time.
    const oldestFirst = (a: StoredPending, b: StoredPending) => a.order - b.order;
    return {
      insert: async (input) => {
        const stored: StoredPending = {
          ...copy(input),
          id: this.ids.uuid(),
          userId,
          status: "pending",
          failure: null,
          createdAt: this.clock.now(),
          resolvedAt: null,
          order: ++this.order,
        };
        this.state.pending.set(stored.id, stored);
        return toPending(stored);
      },
      findById: async (id) => {
        const p = this.state.pending.get(id);
        return p && p.userId === userId ? toPending(p) : null;
      },
      list: async (q) => {
        const oldest = q.order === "oldest";
        let cursor: number | undefined;
        if (q.after !== undefined) {
          const after = this.state.pending.get(q.after);
          if (!after || after.userId !== userId) return [];
          cursor = after.order;
        }
        return own()
          .filter(
            (p) =>
              (q.status === undefined || p.status === q.status) &&
              (q.packType === undefined || p.packType === q.packType) &&
              (cursor === undefined || (oldest ? p.order > cursor : p.order < cursor)),
          )
          .sort((a, b) => (oldest ? oldestFirst(a, b) : oldestFirst(b, a)))
          .slice(0, clampLimit(q.limit, REPO_LIMITS.pendingList))
          .map(toPending);
      },
      listPendingForRecord: async (recordId) =>
        own()
          .filter((p) => p.recordId === recordId && p.status === "pending")
          .sort(oldestFirst)
          .map(toPending),
      resolve: async (id, status, failure) => {
        const p = this.state.pending.get(id);
        if (!p || p.userId !== userId) throw new RecordNotFoundError("Pending change", id);
        if (p.status !== "pending") throw new StaleStateError("Pending change", id, "pending", p.status);
        p.status = status;
        p.failure = failure === undefined ? null : copy(failure);
        p.resolvedAt = this.clock.now();
        return toPending(p);
      },
      countPending: async () => own().filter((p) => p.status === "pending").length,
    };
  }

  private viewConfigRepo(userId: string): ViewConfigRepo {
    return {
      get: async (packType) => {
        const key = tenantKey(userId, packType);
        return this.state.viewConfigs.has(key) ? copy(this.state.viewConfigs.get(key)) : null;
      },
      upsert: async (packType, override) => {
        this.state.viewConfigs.set(tenantKey(userId, packType), copy(override));
      },
      remove: async (packType) => {
        this.state.viewConfigs.delete(tenantKey(userId, packType));
      },
    };
  }

  private packSettingsRepo(userId: string): PackSettingsRepo {
    return {
      get: async (packType) => {
        const s = this.state.packSettings.get(tenantKey(userId, packType));
        return s ? copy(s) : null;
      },
      upsert: async (packType, s) => {
        const key = tenantKey(userId, packType);
        const current = this.state.packSettings.get(key) ?? { enabled: true, captureMode: null };
        this.state.packSettings.set(key, {
          enabled: s.enabled ?? current.enabled,
          captureMode: s.captureMode === undefined ? current.captureMode : s.captureMode,
        });
      },
      listAll: async () => {
        const prefix = tenantKey(userId, "");
        const out: Record<string, PackSetting> = {};
        for (const [key, value] of this.state.packSettings) {
          if (key.startsWith(prefix)) out[key.slice(prefix.length)] = copy(value);
        }
        return out;
      },
    };
  }

  private userSettingsRepo(userId: string): UserSettingsRepo {
    const read = (): UserSettings =>
      copy(this.state.userSettings.get(userId) ?? { ...DEFAULT_USER_SETTINGS });
    return {
      get: async () => read(),
      update: async (p) => {
        const current = read();
        const next: UserSettings = { allowChatApprovals: p.allowChatApprovals ?? current.allowChatApprovals };
        this.state.userSettings.set(userId, next);
        return copy(next);
      },
    };
  }

  private mediaRepo(userId: string): MediaRepo {
    const own = (id: string) => {
      const m = this.state.media.get(id);
      return m && m.userId === userId ? m : undefined;
    };
    const mine = () => [...this.state.media.values()].filter((m) => m.userId === userId);
    const byNewest = (a: MediaEntity, b: MediaEntity) =>
      b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);
    return {
      insert: async (m) => {
        if (this.state.media.has(m.id)) throw new IdConflictError();
        const row: MediaEntity = {
          ...copy(m),
          userId,
          recordId: null,
          status: "uploading",
          attachedAt: null,
          detachedAt: null,
        };
        this.state.media.set(m.id, row);
        return copy(row);
      },
      findById: async (id) => {
        const m = own(id);
        return m ? copy(m) : null;
      },
      recordProcessed: async (id, p) => {
        const m = own(id);
        if (m?.status !== "uploading") throw new RecordNotFoundError("media", id);
        Object.assign(m, copy(p));
      },
      markReady: async (id) => {
        const m = own(id);
        if (m?.status !== "uploading") throw new RecordNotFoundError("media", id);
        m.status = "ready";
      },
      attach: async (id, recordId, at) => {
        const m = own(id);
        if (m?.status !== "ready" || (m.recordId !== null && m.recordId !== recordId)) return false;
        if (!this.state.records.get(recordId) || this.state.records.get(recordId)?.userId !== userId) {
          throw new RecordNotFoundError("record", recordId); // the Postgres FK
        }
        m.recordId ??= recordId;
        m.attachedAt ??= new Date(at);
        m.detachedAt = null;
        return true;
      },
      detach: async (id, at) => {
        const m = own(id);
        if (m && m.status === "ready" && m.attachedAt !== null) m.detachedAt = new Date(at);
      },
      markDeleting: async (ids) => {
        for (const id of ids) {
          const m = own(id);
          if (m) m.status = "deleting";
        }
      },
      markObjectless: async (ids) => {
        for (const id of ids) {
          const m = own(id);
          if (m) {
            m.status = "deleting";
            m.bytes = 0;
          }
        }
      },
      removeObjectless: async (before) => {
        const gone = mine().filter((m) => m.status === "deleting" && m.bytes === 0 && m.createdAt < before);
        for (const m of gone) this.state.media.delete(m.id);
        return gone.length;
      },
      markCollectable: async (ids, cutoffs) => {
        const marked: string[] = [];
        for (const id of new Set(ids)) {
          const m = own(id);
          if (m && collectable(m, cutoffs)) {
            m.status = "deleting";
            marked.push(id);
          }
        }
        return marked;
      },
      remove: async (ids) => {
        for (const id of ids) {
          if (!own(id)) continue;
          this.state.media.delete(id);
          // ON DELETE SET NULL (image_media_id), like the Postgres FK (spec 08 §2).
          for (const p of this.state.linkPreviews.values()) if (p.imageMediaId === id) p.imageMediaId = null;
        }
      },
      usage: async () => {
        let usedBytes = 0;
        let usedCount = 0;
        let heldBytes = 0;
        let heldCount = 0;
        let unsavedBytes = 0;
        let unsavedCount = 0;
        let oldest: Date | null = null;
        for (const m of mine()) {
          if (m.status === "deleting") continue;
          if (m.detachedAt === null) {
            usedBytes += m.bytes;
            usedCount++;
            if (m.attachedAt === null) {
              unsavedBytes += m.bytes;
              unsavedCount++;
            }
          } else {
            heldBytes += m.bytes;
            heldCount++;
            if (!oldest || m.detachedAt < oldest) oldest = m.detachedAt;
          }
        }
        return {
          usedBytes,
          usedCount,
          heldBytes,
          heldCount,
          oldestDetachedAt: oldest ? new Date(oldest) : null,
          unsavedBytes,
          unsavedCount,
        };
      },
      countCreatedSince: async (since) => mine().filter((m) => m.createdAt >= since).length,
      // forTenant calls are serialized: a transaction already has exclusive access.
      lockForUpload: async () => undefined,
      listLargestInUse: async (limit) =>
        mine()
          .filter((m) => m.status === "ready" && m.attachedAt !== null && m.detachedAt === null)
          .sort((a, b) => b.bytes - a.bytes || byNewest(a, b))
          .slice(0, Math.min(Math.max(1, Math.trunc(limit)), 50))
          .map(copy),
      listGcCandidates: async ({ limit, ...cutoffs }) =>
        mine()
          .filter((m) => collectable(m, cutoffs))
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
          .slice(0, Math.max(1, Math.trunc(limit)))
          .map(copy),
      listAll: async () => mine().sort(byNewest).map(copy),
    };
  }

  private linkRepo(userId: string): RecordLinkRepo {
    const mine = () => this.state.links.filter((l) => l.userId === userId);
    const same = (a: { path: string; toRecordId: string }, b: { path: string; toRecordId: string }) =>
      a.path === b.path && a.toRecordId === b.toRecordId;
    const strip = ({ userId: _u, ...l }: RecordLinkEntity & { userId: string }): RecordLinkEntity => copy(l);
    return {
      add: async (fromRecordId, links, at) => {
        // Composite FKs (from/to, user_id) → records.
        for (const id of [fromRecordId, ...links.map((l) => l.toRecordId)]) {
          const r = this.state.records.get(id);
          if (!r || r.userId !== userId) throw new RecordNotFoundError("record", id);
        }
        for (const l of links) {
          const exists = mine().some((m) => m.fromRecordId === fromRecordId && same(m, l));
          if (!exists) {
            this.state.links.push({
              userId,
              fromRecordId,
              toRecordId: l.toRecordId,
              path: l.path,
              createdAt: new Date(at),
            });
          }
        }
      },
      remove: async (fromRecordId, links) => {
        this.state.links = this.state.links.filter(
          (m) => !(m.userId === userId && m.fromRecordId === fromRecordId && links.some((l) => same(m, l))),
        );
      },
      listFrom: async (fromRecordId) =>
        mine()
          .filter((l) => l.fromRecordId === fromRecordId)
          .map(strip),
      listTouching: async (recordIds) => {
        const ids = new Set(recordIds);
        return mine()
          .filter((l) => ids.has(l.fromRecordId) || ids.has(l.toRecordId))
          .sort(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() || (a.fromRecordId < b.fromRecordId ? 1 : -1),
          )
          .map(strip);
      },
      listInbound: async (toRecordId, limit) => {
        const n = clampLimit(limit, REPO_LIMITS.inboundLinks);
        const rows = mine()
          .filter((l) => l.toRecordId === toRecordId)
          .flatMap((l) => {
            const r = this.state.records.get(l.fromRecordId);
            return r && r.status === "active"
              ? [{ record: toRecord(r), path: l.path, linkedAt: l.createdAt }]
              : [];
          })
          .sort(
            (a, b) =>
              b.linkedAt.getTime() - a.linkedAt.getTime() ||
              (a.record.id < b.record.id ? 1 : a.record.id > b.record.id ? -1 : 0),
          );
        return {
          items: rows.slice(0, n).map((x) => ({ ...x, linkedAt: new Date(x.linkedAt) })),
          truncated: rows.length > n,
        };
      },
    };
  }

  private coverRepo(userId: string): CoverRepo {
    const mine = () => [...this.state.covers.values()].filter((c) => c.userId === userId);
    return {
      find: async (recordId) => {
        const hit = mine().find((c) => c.recordId === recordId);
        return hit ? copy(hit) : null;
      },
      listFor: async (recordIds) => {
        const ids = new Set(recordIds);
        return mine()
          .filter((c) => ids.has(c.recordId))
          .map(copy);
      },
      put: async (recordId, state) => {
        // Composite FK (record_id, user_id) → records.
        const r = this.state.records.get(recordId);
        if (!r || r.userId !== userId) throw new RecordNotFoundError("record", recordId);
        const existing = mine().find((c) => c.recordId === recordId);
        const row: CoverEntity = {
          id: existing?.id ?? this.ids.uuid(),
          userId,
          recordId,
          ...copy(state),
          attemptedAt: new Date(state.attemptedAt),
          createdAt: existing?.createdAt ?? new Date(state.attemptedAt),
        };
        this.state.covers.set(row.id, row);
        return copy(row);
      },
    };
  }

  private linkPreviewRepo(userId: string): LinkPreviewRepo {
    const mine = () => [...this.state.linkPreviews.values()].filter((p) => p.userId === userId);
    const ownRecord = (recordId: string) => {
      const r = this.state.records.get(recordId);
      return r !== undefined && r.userId === userId;
    };
    return {
      find: async (recordId, url) => {
        const hit = mine().find((p) => p.recordId === recordId && p.url === url);
        return hit ? copy(hit) : null;
      },
      claim: async (recordId, url, at) => {
        // Composite FK (record_id, user_id) → records: another tenant's or an unknown record fails.
        if (!ownRecord(recordId)) throw new RecordNotFoundError("record", recordId);
        const existing = mine().find((p) => p.recordId === recordId && p.url === url);
        if (existing) {
          existing.status = "pending";
          existing.failure = null;
          existing.attemptedAt = new Date(at);
          return copy(existing);
        }
        const row: LinkPreviewEntity = {
          id: this.ids.uuid(),
          userId,
          recordId,
          url,
          status: "pending",
          failure: null,
          title: null,
          siteName: null,
          description: null,
          finalUrl: null,
          imageUrl: null,
          photoState: "none",
          imageMediaId: null,
          attemptedAt: new Date(at),
          fetchedAt: null,
          createdAt: new Date(at),
        };
        this.state.linkPreviews.set(row.id, row);
        return copy(row);
      },
      update: async (id, p) => {
        const row = this.state.linkPreviews.get(id);
        if (!row || row.userId !== userId) throw new RecordNotFoundError("link preview", id);
        if (p.imageMediaId) {
          const m = this.state.media.get(p.imageMediaId);
          // Composite FK (image_media_id, user_id) → media.
          if (!m || m.userId !== userId) throw new RecordNotFoundError("media", p.imageMediaId);
        }
        for (const [key, value] of Object.entries(p)) {
          if (value !== undefined) (row as unknown as Record<string, unknown>)[key] = copy(value);
        }
        return copy(row);
      },
      // forTenant calls are serialized: a transaction already has exclusive access.
      lockForFetch: async () => undefined,
      recordAttempt: async (at) => {
        const cutoff = at.getTime() - 60 * 60 * 1000;
        this.state.linkFetchAttempts = this.state.linkFetchAttempts.filter(
          (a) => a.userId !== userId || a.at.getTime() >= cutoff,
        );
        this.state.linkFetchAttempts.push({ userId, at: new Date(at) });
      },
      countAttemptsSince: async (since) =>
        this.state.linkFetchAttempts.filter((a) => a.userId === userId && a.at >= since).length,
      pruneOtherUrls: async (recordId, keepUrl, before) => {
        const gone = mine().filter(
          (p) => p.recordId === recordId && p.url !== keepUrl && p.attemptedAt < before,
        );
        for (const p of gone) this.state.linkPreviews.delete(p.id);
        return gone.length;
      },
    };
  }
}

/** The GC predicate (spec 07 §4.6), shared by listGcCandidates and markCollectable. */
function collectable(m: MediaEntity, c: MediaGcCutoffs): boolean {
  return (
    (m.status === "deleting" && m.bytes > 0) ||
    (m.attachedAt === null && m.createdAt < c.uploadsBefore) ||
    (m.status === "ready" && m.detachedAt !== null && m.detachedAt < c.detachedBefore)
  );
}
