// MediaService (spec 07): uploads (validate → process → quota → store), serving, storage usage,
// removing a photo from its record, garbage collection and account purge. Pack-agnostic.
import { mediaKeys } from "../media/keys.ts";
import {
  DEFAULT_MEDIA_LIMITS,
  MAX_UPLOAD_BYTES,
  MEDIA_AVERAGE_PHOTO_BYTES,
  MEDIA_SIZES,
  MEDIA_WIDTHS,
  type MediaLimits,
  type MediaUsageLevel,
  usageLevel,
} from "../media/limits.ts";
import type { ImageProcessor, ImageRejection, MediaStore } from "../media/ports.ts";
import { sniffImageType } from "../media/sniff.ts";
import type { PackRegistry } from "../packs/registry.ts";
import type {
  Actor,
  Clock,
  IdGenerator,
  MediaEntity,
  MediaSize,
  MediaUsageTotals,
  TenantRepos,
  UnitOfWork,
} from "../ports.ts";
import { collectPhotos, mediaIdsIn } from "../views/photo.ts";
import type { RecordService, WriteResult } from "./record-service.ts";
import { err, ok, type ReadOnlyRefusal, type Result, type ServiceError } from "./result.ts";
import { titleOf } from "./support.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** GC works through at most this many rows per user per run (the next run continues). */
const GC_BATCH = 500;

export type MediaRejectReason = "empty" | "too_large" | "unsupported_type" | ImageRejection;

export interface MediaUsage {
  /** Counted towards the quota: photos in use and uploads not yet saved. */
  usedBytes: number;
  usedCount: number;
  /** Held only for undo (replaced or removed); not counted; freed `holdDays` after removal. */
  heldBytes: number;
  heldCount: number;
  /** Part of `used`: uploads not saved to a record (yet); freed after `unattachedHours`. */
  unsavedBytes: number;
  unsavedCount: number;
  limitBytes: number;
  /** When the next held photo is freed (null when none is held). */
  nextReleaseAt: Date | null;
  level: MediaUsageLevel;
  /** Rough number of average photos that still fit (spec 07 §6). */
  photosLeft: number;
  holdDays: number;
}

export type MediaError =
  | { code: "MEDIA_REJECTED"; reason: MediaRejectReason; maxBytes: number; minEdge: number }
  /**
   * `ceiling: "quota"`: the used bytes would pass the quota. `"held"`: used + held for undo would pass
   * twice the quota (the hard ceiling against upload/remove churn); space frees at `usage.nextReleaseAt`.
   */
  | { code: "QUOTA_EXCEEDED"; ceiling: "quota" | "held"; incomingBytes: number; usage: MediaUsage }
  | { code: "RATE_LIMITED"; retryAfterSeconds: number }
  | { code: "NOT_FOUND"; id: string }
  /** Read-only principal (spec 09). */
  | ReadOnlyRefusal;

export interface UploadedMedia {
  id: string;
  /** What a record stores: `/media/<id>`. */
  src: string;
  width: number;
  height: number;
  bytes: number;
  usage: MediaUsage;
}

export type OpenedMedia =
  | { kind: "redirect"; url: string; expiresAt: Date }
  | { kind: "bytes"; bytes: Uint8Array; contentType: string };

export interface StoredPhoto {
  id: string;
  src: string;
  bytes: number;
  recordId: string;
  recordTitle: string;
  packType: string;
  recordStatus: "active" | "archived";
}

export interface GcResult {
  deleted: number;
  freedBytes: number;
  /** Rows whose objects could not be deleted this time (left `deleting`, retried next run). */
  failed: number;
  /** Rows marked but left `deleting` because the deadline passed (the next run deletes them). */
  deferred: number;
  /** Held rows found still referenced by their record and re-attached. */
  reattached: number;
  /** Objectless rows (rejected or discarded uploads) dropped once past the rate window. */
  attempts: number;
}

export interface MediaServiceDeps {
  uow: UnitOfWork;
  packs: PackRegistry;
  clock: Clock;
  ids: IdGenerator;
  store: MediaStore;
  processor: ImageProcessor;
  /** For removing a photo from its record through the normal user write path. */
  records: RecordService;
  limits?: Partial<MediaLimits>;
}

export class MediaService {
  readonly limits: Readonly<MediaLimits>;

  constructor(private readonly deps: MediaServiceDeps) {
    this.limits = Object.freeze({ ...DEFAULT_MEDIA_LIMITS, ...deps.limits });
  }

  /** Upload one image (spec 07 §4.1). Expected failures are values; storage failures throw. */
  async upload(userId: string, bytes: Uint8Array): Promise<Result<UploadedMedia, MediaError>> {
    const reject = (reason: MediaRejectReason) =>
      err<MediaError>({
        code: "MEDIA_REJECTED",
        reason,
        maxBytes: MAX_UPLOAD_BYTES,
        minEdge: this.limits.minEdge,
      });
    if (bytes.byteLength === 0) return reject("empty");
    if (bytes.byteLength > MAX_UPLOAD_BYTES) return reject("too_large");
    const sniffed = sniffImageType(bytes);
    if (!sniffed) return reject("unsupported_type");

    const now = this.deps.clock.now();
    const id = this.deps.ids.uuid();
    const keys = mediaKeys(userId, this.deps.ids.uuid());

    // 1. Cheap pre-check before any decoding, and a reservation: the per-minute limit and a full
    //    storage refuse here, and every attempt that gets past this point (rejected images included)
    //    counts towards the per-minute limit, so a session cannot make the server encode without limit.
    const precheck = await this.deps.uow.forTenant(
      userId,
      async (repos): Promise<Result<true, MediaError>> => {
        await repos.media.lockForUpload();
        const recent = await repos.media.countCreatedSince(new Date(now.getTime() - MINUTE));
        if (recent >= this.limits.uploadsPerMinute) {
          return err({ code: "RATE_LIMITED", retryAfterSeconds: 60 });
        }
        const refused = this.overQuota(await repos.media.usage(), 1);
        if (refused) return err({ ...refused, incomingBytes: 0 });
        await repos.media.insert({
          id,
          keys,
          contentType: sniffed,
          bytes: 0,
          width: 0,
          height: 0,
          createdAt: now,
        });
        return ok(true);
      },
    );
    if (!precheck.ok) return precheck;
    // Releases the reservation: no objects were written, so an objectless row (`deleting`, 0 bytes):
    // not counted, still an attempt this minute; GC drops it after the rate window. Best effort.
    const release = () =>
      this.deps.uow.forTenant(userId, (repos) => repos.media.markObjectless([id])).catch(() => undefined);
    // After objects may have been written: `deleting` with its bytes, so GC deletes the objects.
    const releaseWritten = () =>
      this.deps.uow.forTenant(userId, (repos) => repos.media.markDeleting([id])).catch(() => undefined);

    let processed: Awaited<ReturnType<ImageProcessor["process"]>>;
    try {
      processed = await this.deps.processor.process(bytes, {
        sniffed,
        widths: MEDIA_SIZES.map((s) => MEDIA_WIDTHS[s]),
        maxInputPixels: this.limits.maxInputPixels,
        minEdge: this.limits.minEdge,
      });
    } catch (error) {
      await release();
      throw error;
    }
    if (!processed.ok) {
      await release();
      return reject(processed.reason);
    }
    const { variants, contentType } = processed.value;
    const [small, medium, large] = variants;
    if (!small || !medium || !large || variants.length !== MEDIA_SIZES.length) {
      await release();
      throw new Error("ImageProcessor returned the wrong number of sizes");
    }
    const total = variants.reduce((n, v) => n + v.bytes.byteLength, 0);

    // 2. The binding check, serialized per tenant: the real size against the quota and the ceiling.
    const reserved = await this.deps.uow.forTenant(
      userId,
      async (repos): Promise<Result<MediaUsage, MediaError>> => {
        await repos.media.lockForUpload();
        const totals = await repos.media.usage(); // includes this reservation, at 0 bytes
        const refused = this.overQuota(totals, total);
        if (refused) return err({ ...refused, incomingBytes: total });
        await repos.media.recordProcessed(id, {
          contentType,
          bytes: total,
          width: large.width,
          height: large.height,
        });
        return ok(
          this.usageOf({
            ...totals,
            usedBytes: totals.usedBytes + total,
            unsavedBytes: totals.unsavedBytes + total,
          }),
        );
      },
    );
    if (!reserved.ok) {
      await release();
      return reserved;
    }

    try {
      await this.deps.store.put(keys.s, small.bytes, contentType);
      await this.deps.store.put(keys.m, medium.bytes, contentType);
      await this.deps.store.put(keys.l, large.bytes, contentType);
      await this.deps.uow.forTenant(userId, (repos) => repos.media.markReady(id));
    } catch (error) {
      // Best effort: free what was written and release the reservation. Whatever is left, GC removes
      // later (a `deleting` row, or an unattached one after `unattachedHours`).
      await this.deleteObjects([keys.s, keys.m, keys.l]).catch(() => undefined);
      await releaseWritten();
      throw error;
    }
    return ok({
      id,
      src: `/media/${id}`,
      width: large.width,
      height: large.height,
      bytes: total,
      usage: reserved.value,
    });
  }

  /** Resolve `/media/<id>?size=` for its owner (spec 07 §4.5). Other tenants' ids are NOT_FOUND. */
  async open(userId: string, id: string, size: MediaSize): Promise<Result<OpenedMedia, MediaError>> {
    if (!UUID.test(id)) return err({ code: "NOT_FOUND", id });
    const row = await this.deps.uow.forTenant(userId, (repos) => repos.media.findById(id));
    if (row?.status !== "ready") return err({ code: "NOT_FOUND", id });
    const key = row.keys[size];
    const signed = await this.deps.store.signedGetUrl(key, this.limits.urlTtlSeconds);
    if (signed) return ok({ kind: "redirect", url: signed.url, expiresAt: signed.expiresAt });
    const object = await this.deps.store.get(key);
    if (!object) return err({ code: "NOT_FOUND", id });
    return ok({ kind: "bytes", bytes: object.bytes, contentType: object.contentType });
  }

  async usage(userId: string): Promise<Result<MediaUsage, MediaError>> {
    const totals = await this.deps.uow.forTenant(userId, (repos) => repos.media.usage());
    return ok(this.usageOf(totals));
  }

  /** Settings → Storage: usage and the largest photos in use, with their records. */
  async storage(
    userId: string,
    limit = 10,
  ): Promise<Result<{ usage: MediaUsage; largest: StoredPhoto[] }, MediaError>> {
    return this.deps.uow.forTenant(userId, async (repos) => {
      const totals = await repos.media.usage();
      const rows = await repos.media.listLargestInUse(Math.min(Math.max(1, Math.trunc(limit)), 50));
      const largest: StoredPhoto[] = [];
      for (const row of rows) {
        if (!row.recordId) continue;
        const record = await repos.records.findById(row.recordId);
        if (!record) continue;
        largest.push({
          id: row.id,
          src: `/media/${row.id}`,
          bytes: row.bytes,
          recordId: record.id,
          recordTitle: titleOf(this.deps.packs.get(record.packType), record.data, record.id),
          packType: record.packType,
          recordStatus: record.status,
        });
      }
      return ok({ usage: this.usageOf(totals), largest });
    });
  }

  /**
   * Remove a photo from the record that shows it: a normal user edit (merge patch `null` at the
   * photo's field), so it gets a revision and can be undone; the upload becomes held for undo.
   */
  async removeFromRecord(
    userId: string,
    actor: Actor,
    mediaId: string,
  ): Promise<Result<WriteResult, MediaError | ServiceError>> {
    if (!UUID.test(mediaId)) return err({ code: "NOT_FOUND", id: mediaId });
    const found = await this.deps.uow.forTenant(userId, async (repos) => {
      const row = await repos.media.findById(mediaId);
      if (!row?.recordId || row.detachedAt !== null) return null;
      const record = await repos.records.findById(row.recordId);
      const photo = record ? collectPhotos(record.data).find((p) => p.mediaId === mediaId) : undefined;
      return record && photo
        ? { recordId: record.id, archived: record.status === "archived", segments: photo.segments }
        : null;
    });
    if (!found) return err({ code: "NOT_FOUND", id: mediaId });
    // An archived record is not edited (restore it first); its photo is removed like any other edit then.
    if (found.archived) {
      return err({ code: "INVALID_STATE", message: "Restore the record to remove its photo." });
    }
    return this.deps.records.patchField(
      userId,
      actor,
      found.recordId,
      ["data", ...found.segments].join("."),
      null,
    );
  }

  /**
   * The photo control replaced or removed its own upload before saving (spec 07 §4.6): delete it now
   * instead of after `unattachedHours`. Only an upload not saved to any record; NOT_FOUND otherwise.
   */
  async discardUnsaved(userId: string, mediaId: string): Promise<Result<{ freedBytes: number }, MediaError>> {
    if (!UUID.test(mediaId)) return err({ code: "NOT_FOUND", id: mediaId });
    const now = this.deps.clock.now();
    const doomed = await this.deps.uow.forTenant(userId, async (repos) => {
      const row = await repos.media.findById(mediaId);
      if (!row || row.attachedAt !== null || row.status === "deleting") return null;
      // The unsaved-upload half of the GC predicate, with no age: a save that attached it first wins.
      const marked = await repos.media.markCollectable([mediaId], {
        uploadsBefore: new Date(now.getTime() + DAY),
        detachedBefore: new Date(0),
      });
      return marked.includes(mediaId) ? row : null;
    });
    if (!doomed) return err({ code: "NOT_FOUND", id: mediaId });
    // The objects go now; the row stays (objectless), so the upload still counts as an attempt in the
    // rate window: upload + discard cannot get round the per-minute limit. If an object delete fails,
    // the row stays `deleting` with its bytes and GC retries.
    await this.deleteObjects([doomed.keys.s, doomed.keys.m, doomed.keys.l]);
    await this.deps.uow.forTenant(userId, (repos) => repos.media.markObjectless([mediaId]));
    return ok({ freedBytes: doomed.bytes });
  }

  /**
   * Delete unsaved uploads after `unattachedHours` and held photos after `holdDays` (spec 07 §4.6).
   * `batch` caps the rows worked on (default 500); past `deadline` no further objects are deleted
   * (the rows marked stay `deleting` and the next run finishes them).
   */
  async collectGarbage(userId: string, opts: { batch?: number; deadline?: Date } = {}): Promise<GcResult> {
    const now = this.deps.clock.now();
    const cutoffs = {
      uploadsBefore: new Date(now.getTime() - this.limits.unattachedHours * HOUR),
      detachedBefore: new Date(now.getTime() - this.limits.holdDays * DAY),
    };
    let reattached = 0;
    let attempts = 0;
    const doomed = await this.deps.uow.forTenant(userId, async (repos) => {
      // Objectless rows (released reservations, discarded uploads) only mattered for the rate window.
      attempts = await repos.media.removeObjectless(new Date(now.getTime() - MINUTE));
      const candidates = await repos.media.listGcCandidates({ ...cutoffs, limit: opts.batch ?? GC_BATCH });
      const out: MediaEntity[] = [];
      for (const c of candidates) {
        if (c.status !== "deleting" && c.detachedAt !== null && c.recordId !== null) {
          if (await stillReferenced(repos, c)) {
            if (await repos.media.attach(c.id, c.recordId, now)) reattached++;
            continue;
          }
        }
        out.push(c);
      }
      // The predicate is re-checked row by row: a save or undo that attached a candidate since it was
      // listed keeps it. Only rows marked here lose their objects.
      const marked = new Set(
        await repos.media.markCollectable(
          out.map((m) => m.id),
          cutoffs,
        ),
      );
      return out.filter((m) => marked.has(m.id));
    });
    const { deleted, failed, deferred } = await this.deleteRows(userId, doomed, opts.deadline);
    return {
      deleted: deleted.length,
      freedBytes: deleted.reduce((n, m) => n + m.bytes, 0),
      failed,
      deferred,
      reattached,
      attempts,
    };
  }

  /**
   * Delete every upload of a user, objects and rows (account deletion, `db:seed --reset`). Throws if
   * an object cannot be deleted (the rows stay `deleting`, so a retry finishes the job).
   */
  async purgeUser(userId: string): Promise<{ deleted: number }> {
    const rows = await this.deps.uow.forTenant(userId, async (repos) => {
      const all = await repos.media.listAll();
      await repos.media.markDeleting(all.map((m) => m.id));
      return all;
    });
    const { deleted, failed } = await this.deleteRows(userId, rows);
    if (failed > 0) throw new Error(`Could not delete ${failed} stored photo(s); run the purge again.`);
    return { deleted: deleted.length };
  }

  /** The quota refusal for `incoming` more bytes, if any (without `incomingBytes`). */
  private overQuota(
    totals: MediaUsageTotals,
    incoming: number,
  ): Omit<Extract<MediaError, { code: "QUOTA_EXCEEDED" }>, "incomingBytes"> | null {
    const usage = this.usageOf(totals);
    if (totals.usedBytes + incoming > this.limits.quotaBytes) {
      return { code: "QUOTA_EXCEEDED", ceiling: "quota", usage };
    }
    if (totals.usedBytes + totals.heldBytes + incoming > 2 * this.limits.quotaBytes) {
      return { code: "QUOTA_EXCEEDED", ceiling: "held", usage };
    }
    return null;
  }

  usageOf(t: MediaUsageTotals): MediaUsage {
    const limitBytes = this.limits.quotaBytes;
    return {
      usedBytes: t.usedBytes,
      usedCount: t.usedCount,
      heldBytes: t.heldBytes,
      heldCount: t.heldCount,
      unsavedBytes: t.unsavedBytes,
      unsavedCount: t.unsavedCount,
      limitBytes,
      nextReleaseAt: t.oldestDetachedAt
        ? new Date(t.oldestDetachedAt.getTime() + this.limits.holdDays * DAY)
        : null,
      level: usageLevel(t.usedBytes, limitBytes),
      photosLeft: Math.max(0, Math.floor((limitBytes - t.usedBytes) / MEDIA_AVERAGE_PHOTO_BYTES)),
      holdDays: this.limits.holdDays,
    };
  }

  private async deleteObjects(keys: readonly string[]): Promise<void> {
    for (const key of keys) await this.deps.store.delete(key);
  }

  private async deleteRows(
    userId: string,
    rows: readonly MediaEntity[],
    deadline?: Date,
  ): Promise<{ deleted: MediaEntity[]; failed: number; deferred: number }> {
    const deleted: MediaEntity[] = [];
    let failed = 0;
    let deferred = 0;
    for (const row of rows) {
      if (deadline && this.deps.clock.now() >= deadline) {
        deferred++;
        continue;
      }
      try {
        await this.deleteObjects([row.keys.s, row.keys.m, row.keys.l]);
        deleted.push(row);
      } catch {
        failed++;
      }
    }
    if (deleted.length > 0) {
      await this.deps.uow.forTenant(userId, (repos) => repos.media.remove(deleted.map((m) => m.id)));
    }
    return { deleted, failed, deferred };
  }
}

/** A held row whose record's current data still shows it (bookkeeping drift): keep it, re-attach. */
async function stillReferenced(repos: TenantRepos, media: MediaEntity): Promise<boolean> {
  if (!media.recordId) return false;
  const record = await repos.records.findById(media.recordId);
  return record !== null && mediaIdsIn(record.data).has(media.id);
}
