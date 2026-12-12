// CoverService (2026-12-11): a portrait cover for a record, as a link to a public catalogue's image.
// Pack-agnostic: a pack opts in with `coverLookup`. After a save the server looks once (outside any
// transaction), keeps the provider's image URL and a credit link, and the person's browser loads the
// image from the provider. Nothing is downloaded or stored but the reference, and nothing is shared
// across tenants.
import {
  COVER_CREDIT,
  type CoverProvider,
  coverLookupKey,
  coverQueryOf,
  pickCover,
} from "../covers/match.ts";
import type { CoverFinder } from "../covers/ports.ts";
import type { PackRegistry } from "../packs/registry.ts";
import { upcast } from "../packs/upcast.ts";
import type { Actor, Clock, CoverEntity, CoverState, RecordEntity, UnitOfWork } from "../ports.ts";
import { err, ok, type Result } from "./result.ts";
import { isUser } from "./support.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A lookup older than this that never finished (a crashed instance) may start again. */
const STALE_PENDING_MS = 5 * MINUTE;
/** A provider that could not be reached is asked again on a later save, at most this often. */
const RETRY_FAILED_MS = DAY;
const ALLOWED_IMAGE_HOSTS = new Set(["covers.openlibrary.org", "static.tvmaze.com"]);

/** What the dashboard shows: the image to load from the provider, and who to credit. */
export interface CoverView {
  imageUrl: string;
  largeImageUrl: string;
  sourceUrl: string;
  credit: string;
}

export type CoverSyncOutcome =
  | { kind: "nothing" }
  | { kind: "looked_up"; status: "found" | "none" | "failed" };

export interface CoverServiceDeps {
  uow: UnitOfWork;
  packs: PackRegistry;
  clock: Clock;
  finder: CoverFinder;
  /** `false` (COVERS=off): nothing is looked up and no cover is shown. Default true. */
  enabled?: boolean;
  /** Called with a short message for unexpected failures (never user data). */
  log?: (message: string) => void;
}

/** An https URL on one of the providers' image hosts: anything else is never shown. */
function safeImageUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ALLOWED_IMAGE_HOSTS.has(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

function safePageUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export class CoverService {
  constructor(private readonly deps: CoverServiceDeps) {}

  /** The record's cover, or null (no lookup for its pack or kind, none found, removed, or turned off). */
  async get(userId: string, recordId: string): Promise<Result<CoverView | null>> {
    const covers = await this.listFor(userId, [recordId]);
    if (!covers.ok) return covers;
    return ok(covers.value.get(recordId) ?? null);
  }

  /** Covers of these records, by record id; records without one are absent. */
  async listFor(userId: string, recordIds: readonly string[]): Promise<Result<Map<string, CoverView>>> {
    const out = new Map<string, CoverView>();
    if (!this.enabled() || recordIds.length === 0) return ok(out);
    const rows = await this.deps.uow.forTenant(userId, (repos) => repos.covers.listFor(recordIds));
    for (const row of rows) {
      const view = this.viewOf(row);
      if (view) out.set(row.recordId, view);
    }
    return ok(out);
  }

  /**
   * Background work after a committed write of `recordId`: looks up a cover when the record's title,
   * creator, year or kind is new since the last lookup. Never throws.
   */
  async syncAfterWrite(userId: string, recordId: string): Promise<CoverSyncOutcome> {
    return this.sync(userId, recordId, RETRY_FAILED_MS);
  }

  private async sync(userId: string, recordId: string, retryFailedMs: number): Promise<CoverSyncOutcome> {
    if (!this.enabled()) return { kind: "nothing" };
    try {
      const now = this.deps.clock.now();
      const claimed = await this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.findById(recordId);
        if (record?.status !== "active") return undefined;
        const query = this.queryOf(record);
        const row = await repos.covers.find(recordId);
        if (!query) {
          // A kind with no catalogue (a book turned film) or no title: drop a cover it no longer fits.
          if (row && row.status !== "none" && row.status !== "removed") {
            await repos.covers.put(recordId, emptyState("", now));
          }
          return undefined;
        }
        const key = coverLookupKey(query);
        if (row && !this.shouldLookUp(row, key, now, retryFailedMs)) return undefined;
        await repos.covers.put(recordId, { ...emptyState(key, now), status: "pending" });
        return { query, key };
      });
      if (!claimed) return { kind: "nothing" };

      let state: CoverState;
      try {
        const candidates = await this.deps.finder.search(claimed.query);
        const match = pickCover(claimed.query, candidates);
        const imageUrl = safeImageUrl(match?.imageUrl ?? null);
        const sourceUrl = safePageUrl(match?.sourceUrl ?? null);
        state =
          match && imageUrl && sourceUrl
            ? {
                ...emptyState(claimed.key, now),
                status: "found",
                provider: claimed.query.provider,
                imageUrl,
                largeImageUrl: safeImageUrl(match.largeImageUrl ?? null) ?? imageUrl,
                sourceUrl,
              }
            : { ...emptyState(claimed.key, now), status: "none" };
      } catch {
        state = { ...emptyState(claimed.key, now), status: "failed" };
      }
      // Kept only if nothing changed meanwhile: the person may have removed it, or edited the title.
      const stored = await this.deps.uow.forTenant(userId, async (repos) => {
        const row = await repos.covers.find(recordId);
        if (row?.status !== "pending" || row.lookupKey !== claimed.key) return false;
        await repos.covers.put(recordId, state);
        return true;
      });
      if (!stored) return { kind: "nothing" };
      return { kind: "looked_up", status: state.status as "found" | "none" | "failed" };
    } catch (error) {
      this.deps.log?.(`cover sync failed (${error instanceof Error ? error.name : "unknown"})`);
      return { kind: "nothing" };
    }
  }

  /**
   * Backfill (`pnpm covers:backfill`): looks up covers for this person's records that a save never
   * did, such as records written before covers existed, by the seed, or while COVERS was off. One
   * record at a time with `syncAfterWrite`'s rules: a record already looked up for its current title,
   * creator and year, or whose cover was removed, is left alone. Unlike after a save, a provider that
   * could not be reached is asked again at once.
   */
  async syncMissing(
    userId: string,
  ): Promise<{ checked: number; found: number; none: number; failed: number }> {
    const totals = { checked: 0, found: 0, none: 0, failed: 0 };
    if (!this.enabled()) return totals;
    for (const pack of this.deps.packs.list()) {
      if (!pack.coverLookup) continue;
      const due = await this.deps.uow.forTenant(userId, async (repos) => {
        const { items } = await repos.records.listActive({ packType: pack.type });
        const withQuery = items.filter((r) => this.queryOf(r));
        const rows = await repos.covers.listFor(withQuery.map((r) => r.id));
        const done = new Set(rows.filter((r) => r.status !== "failed").map((r) => r.recordId));
        return withQuery.filter((r) => !done.has(r.id)).map((r) => r.id);
      });
      for (const recordId of due) {
        totals.checked++;
        const outcome = await this.sync(userId, recordId, 0); // run by hand: retry failures now
        if (outcome.kind === "looked_up") totals[outcome.status]++;
      }
    }
    return totals;
  }

  /**
   * "Remove cover": the person only. Not looked up again for the same title, creator and year; a
   * change to them looks again.
   */
  async remove(userId: string, actor: Actor, recordId: string): Promise<Result<null>> {
    if (!isUser(actor)) {
      return err({ code: "FORBIDDEN", message: "Only you can remove a cover, in the dashboard." });
    }
    return this.deps.uow.forTenant(userId, async (repos) => {
      const record = await repos.records.findById(recordId);
      if (!record) return err({ code: "NOT_FOUND", id: recordId });
      const query = this.queryOf(record);
      const key = query ? coverLookupKey(query) : "";
      await repos.covers.put(recordId, { ...emptyState(key, this.deps.clock.now()), status: "removed" });
      return ok(null);
    });
  }

  private enabled(): boolean {
    return this.deps.enabled !== false;
  }

  private queryOf(record: RecordEntity) {
    const pack = this.deps.packs.get(record.packType);
    if (!pack?.coverLookup) return undefined;
    const data = upcast(pack, record.data, record.schemaVersion).data as Record<string, unknown>;
    return coverQueryOf(pack, data);
  }

  private shouldLookUp(row: CoverEntity, key: string, now: Date, retryFailedMs: number): boolean {
    // Something else to look up (a corrected title, a new year): always, even over a lookup still
    // running for the old one (its late result is then dropped) or a cover the person removed (they
    // removed that match, not every future one).
    if (row.lookupKey !== key) return true;
    if (row.status === "removed") return false;
    const age = now.getTime() - row.attemptedAt.getTime();
    if (row.status === "pending") return age >= STALE_PENDING_MS;
    return row.status === "failed" && age >= retryFailedMs;
  }

  private viewOf(row: CoverEntity): CoverView | undefined {
    if (row.status !== "found" || !row.provider) return undefined;
    const imageUrl = safeImageUrl(row.imageUrl);
    const sourceUrl = safePageUrl(row.sourceUrl);
    if (!imageUrl || !sourceUrl) return undefined;
    const credit = Object.hasOwn(COVER_CREDIT, row.provider)
      ? COVER_CREDIT[row.provider as CoverProvider]
      : undefined;
    if (!credit) return undefined;
    return { imageUrl, largeImageUrl: safeImageUrl(row.largeImageUrl) ?? imageUrl, sourceUrl, credit };
  }
}

function emptyState(lookupKey: string, at: Date): CoverState {
  return {
    lookupKey,
    status: "none",
    provider: null,
    imageUrl: null,
    largeImageUrl: null,
    sourceUrl: null,
    attemptedAt: at,
  };
}
