// LinkPreviewService (spec 08): previews of a record's source link and the photo taken from it.
// Pack-agnostic: a pack opts in with `sourceLink`. Network I/O and HTML parsing are ports; the rules
// (when to fetch, what to keep, when a photo may be added, who it is attributed to) live here.

import { extractPreview } from "../link-preview/extract.ts";
import { DEFAULT_LINK_PREVIEW_LIMITS, type LinkPreviewLimits } from "../link-preview/limits.ts";
import type { HtmlMetaReader, LinkFetcher } from "../link-preview/ports.ts";
import { isPreviewable, normalizePreviewUrl, siteLabel } from "../link-preview/url.ts";
import type { PackRegistry } from "../packs/registry.ts";
import type { PackDefinition } from "../packs/types.ts";
import { upcast } from "../packs/upcast.ts";
import type {
  Actor,
  Clock,
  JsonObject,
  LinkPhotoState,
  LinkPreviewEntity,
  LinkPreviewMetadata,
  LinkPreviewRepo,
  RecordEntity,
  UnitOfWork,
} from "../ports.ts";
import { mediaIdOf, readPhoto } from "../views/photo.ts";
import { prepareUpdate } from "../write-policy/prepare-update.ts";
import type { MediaService } from "./media-service.ts";
import { err, ok, type Result, type ServiceError } from "./result.ts";
import { titleOf } from "./support.ts";
import { LINK_PREVIEW_SYSTEM_ACTOR, replaceData } from "./writes.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
/** `credit.source_url` and `credit.author` caps of the photo schema (spec 01). */
const MAX_CREDIT_URL = 2000;
const MAX_CREDIT_AUTHOR = 200;

export type LinkPreviewError = ServiceError | { code: "RATE_LIMITED"; retryAfterSeconds: number };

/** What the record page shows (spec 08 §3.3). Text fields are cleaned plain text. */
export interface LinkPreviewView {
  /** The record's link, normalised. */
  url: string;
  /** Its host without "www." (shown when the page names no site). */
  host: string;
  /** `none`: never fetched (or not previewable); `pending`: a fetch is running (younger than the stale limit). */
  status: "none" | "pending" | "ready" | "failed";
  title: string | null;
  siteName: string | null;
  description: string | null;
  /** The stored photo from this link (spec 08 L12), only while it is the record's photo and ready. */
  thumbnailMediaId: string | null;
  /** Set when the page's photo was skipped because the photo storage is full (L8). */
  photoNote: "quota_full" | null;
  fetchedAt: Date | null;
  /** The Refresh control is offered (previews enabled, an active record with a previewable link). */
  refreshable: boolean;
}

/** What Refresh preview did: the view to show, and whether this attempt failed (a kept preview stays). */
export interface LinkRefreshResult {
  view: LinkPreviewView;
  lastAttemptFailed: boolean;
}

/** What one sync did (for logs and tests; callers in the web layer ignore it). */
export type LinkSyncOutcome =
  | { kind: "nothing" }
  | { kind: "declined" }
  | { kind: "rate_limited" }
  | { kind: "fetched"; status: "ready" | "failed"; failure: string | null; photoState: LinkPhotoState };

export interface LinkPreviewServiceDeps {
  /** The raw UnitOfWork (not the post-commit-notifying one): the system photo write must not re-trigger a sync. */
  uow: UnitOfWork;
  packs: PackRegistry;
  clock: Clock;
  fetcher: LinkFetcher;
  reader: HtmlMetaReader;
  media: MediaService;
  limits?: Partial<LinkPreviewLimits>;
  /** Called with a short message for unexpected failures of the background sync (never user data). */
  log?: (message: string) => void;
  /** `false` (LINK_PREVIEWS=off): nothing is ever fetched and no Refresh control is offered. Default true. */
  enabled?: boolean;
}

interface Target {
  record: RecordEntity;
  pack: PackDefinition;
  field: string;
  photoField: string | undefined;
  url: string;
  data: JsonObject;
}

type Begin =
  | { kind: "stop"; outcome: LinkSyncOutcome }
  | { kind: "refused"; error: LinkPreviewError }
  | { kind: "claimed"; target: Target; row: LinkPreviewEntity; previous: LinkPreviewEntity | null };

export class LinkPreviewService {
  readonly limits: Readonly<LinkPreviewLimits>;

  constructor(private readonly deps: LinkPreviewServiceDeps) {
    this.limits = Object.freeze({ ...DEFAULT_LINK_PREVIEW_LIMITS, ...deps.limits });
  }

  /** The stored preview for the record's current link (no fetch), or null when it has none / the pack has no link. */
  async get(userId: string, recordId: string): Promise<Result<LinkPreviewView | null>> {
    const now = this.deps.clock.now();
    return this.deps.uow.forTenant(userId, async (repos) => {
      const record = await repos.records.findById(recordId);
      if (!record) return err({ code: "NOT_FOUND", id: recordId });
      const target = this.targetOf(record);
      if (!target) return ok(null);
      const row = await repos.linkPreviews.find(record.id, target.url);
      const refreshable = this.enabled() && record.status === "active" && isPreviewable(target.url);
      const base: LinkPreviewView = {
        url: target.url,
        host: siteLabel(target.url),
        status: "none",
        title: null,
        siteName: null,
        description: null,
        thumbnailMediaId: null,
        photoNote: null,
        fetchedAt: null,
        refreshable,
      };
      if (!row || !isPreviewable(target.url)) return ok(base);
      let status: LinkPreviewView["status"] = row.status;
      if (row.status === "pending" && now.getTime() - row.attemptedAt.getTime() >= this.staleMs()) {
        // A fetch that never finished (crashed instance): quietly a plain link.
        status = row.fetchedAt ? (row.title || row.description ? "ready" : "failed") : "failed";
      }
      let thumbnailMediaId: string | null = null;
      if (
        row.photoState === "applied" &&
        row.imageMediaId &&
        this.photoMediaId(target) === row.imageMediaId
      ) {
        const media = await repos.media.findById(row.imageMediaId);
        if (media?.status === "ready") thumbnailMediaId = media.id;
      }
      return ok({
        ...base,
        status,
        title: row.title,
        siteName: row.siteName,
        description: row.description,
        thumbnailMediaId,
        photoNote: row.photoState === "quota_full" ? "quota_full" : null,
        fetchedAt: row.fetchedAt,
      });
    });
  }

  /**
   * Background work after a committed write of `recordId` (spec 08 §3.1): fetches a preview for a link
   * that has none, records a declined photo, prunes old links. Never throws.
   */
  async syncAfterWrite(userId: string, recordId: string): Promise<LinkSyncOutcome> {
    if (!this.enabled()) return { kind: "nothing" };
    try {
      const begun = await this.begin(userId, recordId, false);
      if (begun.kind === "stop") return begun.outcome;
      if (begun.kind === "refused") return { kind: "nothing" };
      return await this.fetchAndStore(userId, begun);
    } catch (error) {
      this.deps.log?.(`link preview sync failed (${error instanceof Error ? error.name : "unknown"})`);
      return { kind: "nothing" };
    }
  }

  /** The Refresh preview control (spec 08 §3.2): user only, cooldown per link, same photo rules. */
  async refresh(
    userId: string,
    actor: Actor,
    recordId: string,
  ): Promise<Result<LinkRefreshResult, LinkPreviewError>> {
    if (actor.kind !== "user") {
      return err({ code: "FORBIDDEN", message: "Only you can refresh a link preview, in the dashboard." });
    }
    if (!this.enabled()) {
      return err({ code: "INVALID_STATE", message: "Link previews are turned off on this server." });
    }
    const begun = await this.begin(userId, recordId, true);
    if (begun.kind === "refused") return err(begun.error);
    let lastAttemptFailed = false;
    if (begun.kind === "claimed") {
      const outcome = await this.fetchAndStore(userId, begun);
      lastAttemptFailed = outcome.kind === "fetched" && outcome.status === "failed";
    }
    const view = await this.get(userId, recordId);
    if (!view.ok) return view;
    if (!view.value) return err({ code: "INVALID_STATE", message: "This record has no link to preview." });
    return ok({ view: view.value, lastAttemptFailed });
  }

  private enabled(): boolean {
    return this.deps.enabled !== false;
  }

  private staleMs(): number {
    return this.limits.pendingStaleSeconds * SECOND;
  }

  private targetOf(record: RecordEntity): Target | undefined {
    const pack = this.deps.packs.get(record.packType);
    const link = pack?.sourceLink;
    if (!pack || !link) return undefined;
    const data = upcast(pack, record.data, record.schemaVersion).data as JsonObject;
    const url = normalizePreviewUrl(data[link.field]);
    if (!url) return undefined;
    return { record, pack, field: link.field, photoField: link.photoField, url, data };
  }

  /** The media id of the record's current photo at the pack's photo field, if it is an upload. */
  private photoMediaId(target: Target): string | undefined {
    if (!target.photoField) return undefined;
    const photo = readPhoto(target.data[target.photoField]);
    return photo ? mediaIdOf(photo.src) : undefined;
  }

  private hasPhoto(target: Target): boolean {
    if (!target.photoField) return false;
    const value = target.data[target.photoField];
    return value !== undefined && value !== null;
  }

  /** Transaction 1: decide whether to fetch, and claim the row (spec 08 §3.1 steps 1–3). */
  private async begin(userId: string, recordId: string, force: boolean): Promise<Begin> {
    const now = this.deps.clock.now();
    const stop = (outcome: LinkSyncOutcome = { kind: "nothing" }): Begin => ({ kind: "stop", outcome });
    return this.deps.uow.forTenant(userId, async (repos): Promise<Begin> => {
      const record = await repos.records.findById(recordId);
      if (!record) {
        return force ? { kind: "refused", error: { code: "NOT_FOUND", id: recordId } } : stop();
      }
      const target = this.targetOf(record);
      const keepFrom = new Date(now.getTime() - this.limits.keepOtherUrlsDays * DAY);
      if (this.deps.packs.get(record.packType)?.sourceLink) {
        await repos.linkPreviews.pruneOtherUrls(record.id, target?.url ?? null, keepFrom);
      }
      const refuse = (message: string): Begin =>
        force ? { kind: "refused", error: { code: "INVALID_STATE", message } } : stop();
      if (!target) return refuse("This record has no link to preview.");
      if (record.status !== "active") return refuse("Restore the record to refresh its link preview.");
      if (!isPreviewable(target.url)) return refuse("This kind of link has no preview.");

      let previous = await repos.linkPreviews.find(record.id, target.url);
      // The user removed or replaced the photo we added (edit, undo, Storage → Remove): remember it.
      if (
        previous?.photoState === "applied" &&
        previous.imageMediaId &&
        this.photoMediaId(target) !== previous.imageMediaId
      ) {
        previous = await repos.linkPreviews.update(previous.id, { photoState: "declined" });
        if (!force) return stop({ kind: "declined" });
      }
      if (previous && !force) {
        const stalePending =
          previous.status === "pending" && now.getTime() - previous.attemptedAt.getTime() >= this.staleMs();
        if (!stalePending) return stop();
      }
      if (previous && force) {
        const waited = now.getTime() - previous.attemptedAt.getTime();
        const cooldown = this.limits.refreshCooldownSeconds * SECOND;
        if (waited < cooldown) {
          return {
            kind: "refused",
            error: {
              code: "RATE_LIMITED",
              retryAfterSeconds: Math.max(1, Math.ceil((cooldown - waited) / SECOND)),
            },
          };
        }
      }
      await repos.linkPreviews.lockForFetch();
      // Under the lock, look again: a concurrent sync or refresh of the same link may have claimed it
      // while this one waited, and two fetches of one page would be one too many.
      const latest = await repos.linkPreviews.find(record.id, target.url);
      if (latest && latest.attemptedAt.getTime() !== previous?.attemptedAt.getTime()) {
        return force
          ? {
              kind: "refused",
              error: { code: "RATE_LIMITED", retryAfterSeconds: this.limits.refreshCooldownSeconds },
            }
          : stop();
      }
      // The limit counts fetches actually started (the attempt log), refreshes included.
      const recent = await repos.linkPreviews.countAttemptsSince(new Date(now.getTime() - MINUTE));
      if (recent >= this.limits.fetchesPerMinute) {
        // No row is written: the next save (or a refresh a minute later) tries again.
        return force
          ? { kind: "refused", error: { code: "RATE_LIMITED", retryAfterSeconds: 60 } }
          : stop({ kind: "rate_limited" });
      }
      await repos.linkPreviews.recordAttempt(now);
      const row = await repos.linkPreviews.claim(record.id, target.url, now);
      return { kind: "claimed", target, row, previous };
    });
  }

  /** Steps 4–7: fetch, store the metadata, and maybe add the page's photo. */
  private async fetchAndStore(
    userId: string,
    begun: Extract<Begin, { kind: "claimed" }>,
  ): Promise<LinkSyncOutcome> {
    const { target, row, previous } = begun;
    const page = await this.deps.fetcher.fetchPage(target.url);
    let meta: LinkPreviewMetadata | undefined;
    let failure: string | null = page.ok ? null : page.failure.code;
    if (page.ok) {
      try {
        meta = extractPreview(this.deps.reader.read(page.value.html), page.value.finalUrl);
      } catch {
        failure = "unreadable";
      }
    }
    const now = this.deps.clock.now();
    if (!meta) {
      // A failed refresh keeps the last good preview, with its own fetch time (the card must not
      // claim a fresh preview) and the failure recorded; a first fetch is a quiet failure (a plain link).
      const keep = previous?.status === "ready";
      await this.updateIfCurrent(
        userId,
        row,
        keep ? { status: "ready", failure } : { status: "failed", failure, fetchedAt: now },
      );
      return { kind: "fetched", status: "failed", failure, photoState: previous?.photoState ?? "none" };
    }
    const found = meta;

    // Transaction 2: store the metadata, then decide the photo on the current record.
    const decided = await this.deps.uow.forTenant(userId, async (repos) => {
      const current = await repos.linkPreviews.find(target.record.id, target.url);
      if (!current || current.attemptedAt.getTime() !== row.attemptedAt.getTime()) return null;
      const record = await repos.records.findById(target.record.id);
      const fresh = record ? this.targetOf(record) : undefined;
      let photoState: LinkPhotoState = current.photoState;
      let candidate = false;
      const settled = photoState === "declined" || photoState === "applied";
      if (target.photoField && !settled && record?.status === "active" && fresh?.url === target.url) {
        if (this.hasPhoto(fresh)) photoState = "had_photo";
        else if (!found.imageUrl) photoState = "no_image";
        else candidate = true;
      }
      await repos.linkPreviews.update(current.id, {
        ...found,
        status: "ready",
        failure: null,
        fetchedAt: now,
        photoState,
      });
      return { photoState, candidate };
    });
    if (!decided) return { kind: "fetched", status: "ready", failure: null, photoState: "none" };
    if (!decided.candidate || !found.imageUrl) {
      return { kind: "fetched", status: "ready", failure: null, photoState: decided.photoState };
    }
    const photoState = await this.addPhoto(userId, target, row, found, found.imageUrl);
    return { kind: "fetched", status: "ready", failure: null, photoState };
  }

  /** Download the page's photo, put it through the upload pipeline and set it as the record's photo. */
  private async addPhoto(
    userId: string,
    target: Target,
    row: LinkPreviewEntity,
    meta: LinkPreviewMetadata,
    imageUrl: string,
  ): Promise<LinkPhotoState> {
    const setState = async (photoState: LinkPhotoState) => {
      await this.updateIfCurrent(userId, row, { photoState });
      return photoState;
    };
    const usage = await this.deps.media.usage(userId);
    if (usage.ok && usage.value.level === "full") return setState("quota_full");
    const image = await this.deps.fetcher.fetchImage(imageUrl);
    if (!image.ok) return setState("failed");
    const uploaded = await this.deps.media.upload(userId, image.value.bytes);
    if (!uploaded.ok) return setState(uploaded.error.code === "QUOTA_EXCEEDED" ? "quota_full" : "failed");
    const mediaId = uploaded.value.id;
    const pageUrl = meta.finalUrl ?? target.url;
    const creditUrl = pageUrl.length <= MAX_CREDIT_URL ? pageUrl : `${new URL(pageUrl).origin}/`;
    const now = this.deps.clock.now();

    // Transaction 3: re-check everything under the record lock, then a system revision.
    const applied = await this.deps.uow
      .forTenant(userId, async (repos): Promise<LinkPhotoState | null> => {
        const record = await repos.records.lockById(target.record.id);
        const fresh = record ? this.targetOf(record) : undefined;
        const current = await repos.linkPreviews.find(target.record.id, target.url);
        if (
          !record ||
          !fresh ||
          !target.photoField ||
          record.status !== "active" ||
          fresh.url !== target.url ||
          !current ||
          current.attemptedAt.getTime() !== row.attemptedAt.getTime() ||
          current.photoState === "declined"
        ) {
          // Spec 08 §3.1 step 7: a check failing leaves this attempt's row saying `had_photo`
          // (a declined photo stays declined; a superseded attempt is not ours to touch).
          if (
            current &&
            current.attemptedAt.getTime() === row.attemptedAt.getTime() &&
            current.photoState !== "declined"
          ) {
            await repos.linkPreviews.update(current.id, { photoState: "had_photo" });
            return "had_photo";
          }
          return null;
        }
        if (this.hasPhoto(fresh)) {
          await repos.linkPreviews.update(current.id, { photoState: "had_photo" });
          return "had_photo";
        }
        const title = titleOf(target.pack, fresh.data, record.id).trim().slice(0, 300);
        const photo = {
          src: `/media/${mediaId}`,
          alt: title,
          credit: {
            author: (meta.siteName ?? siteLabel(pageUrl)).slice(0, MAX_CREDIT_AUTHOR),
            source_url: creditUrl,
          },
          origin: "source_link",
        };
        const prepared = prepareUpdate(target.pack, record, { [target.photoField]: photo });
        if (!prepared.ok || !prepared.changed) return null;
        await replaceData(
          repos,
          target.pack,
          record,
          { previous: prepared.previous, next: prepared.next, operation: "update" },
          LINK_PREVIEW_SYSTEM_ACTOR,
          now,
        );
        await repos.linkPreviews.update(current.id, { photoState: "applied", imageMediaId: mediaId });
        return "applied";
      })
      .catch(() => null);
    if (applied === "applied") return applied;
    // Not used: free the upload at once instead of after a day.
    await this.deps.media.discardUnsaved(userId, mediaId).catch(() => undefined);
    return applied ?? "failed";
  }

  /** Update the claimed row unless a newer attempt (or a pruned link) superseded it. */
  private async updateIfCurrent(
    userId: string,
    row: LinkPreviewEntity,
    patch: Parameters<LinkPreviewRepo["update"]>[1],
  ): Promise<void> {
    await this.deps.uow.forTenant(userId, async (repos) => {
      const current = await repos.linkPreviews.find(row.recordId, row.url);
      if (!current || current.attemptedAt.getTime() !== row.attemptedAt.getTime()) return;
      await repos.linkPreviews.update(current.id, patch);
    });
  }
}
