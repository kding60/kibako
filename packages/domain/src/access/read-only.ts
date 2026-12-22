// Read-only principals (spec 09 D3): the public demo's guard, deny by default at two layers.
//
//  1. Service entry: a proxy lets through only the methods declared as reads below; any other method
//     (including one added later) resolves to `err(READ_ONLY_DEMO)` without running.
//  2. Repositories: the services' UnitOfWork hands out repos whose only callable methods are the
//     declared reads; anything else throws `ReadOnlyError` (mapped to READ_ONLY_DEMO by runService).
//     This catches a write hidden inside a read path, so nothing per visitor reaches the shared tenant.
//
// Classifying a new method as a read is a deliberate edit here; until then it is refused.
import { ReadOnlyError } from "../errors.ts";
import type { TenantRepos, UnitOfWork } from "../ports.ts";
import type { CoverService } from "../services/cover-service.ts";
import type { HistoryService } from "../services/history-service.ts";
import type { LinkPreviewService } from "../services/link-preview-service.ts";
import type { MediaService } from "../services/media-service.ts";
import type { PackSettingsService } from "../services/pack-settings-service.ts";
import type { PendingService } from "../services/pending-service.ts";
import type { RecordService } from "../services/record-service.ts";
import { err, readOnlyRefusal } from "../services/result.ts";
import type { UserSettingsService } from "../services/user-settings-service.ts";
import type { ViewService } from "../services/view-service.ts";

/** Who is asking: `read-only` = the public demo (spec 09). */
export type Access = "read-write" | "read-only";

/** The names of `T`'s methods (public members whose value is a function). */
export type MethodName<T> = {
  [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never;
}[keyof T] &
  string;

/**
 * Repository reads, per repo. Exhaustive over `TenantRepos` (a new repo does not compile until it is
 * listed); a method missing from its list is refused.
 */
export const READ_REPO_METHODS = {
  covers: ["find", "listFor"],
  links: ["listFrom", "listTouching", "listInbound"],
  linkPreviews: ["find", "countAttemptsSince"],
  media: ["findById", "usage", "countCreatedSince", "listLargestInUse", "listGcCandidates", "listAll"],
  records: ["findById", "findByIds", "findByIdentity", "search", "list", "listActive", "countsByPack"],
  revisions: ["listForRecord", "latestForRecord", "countForRecord", "findById", "listRecent"],
  pending: ["findById", "list", "listPendingForRecord", "countPending"],
  viewConfigs: ["get"],
  packSettings: ["get", "listAll"],
  userSettings: ["get"],
} as const satisfies { [K in keyof TenantRepos]: readonly MethodName<TenantRepos[K]>[] };

/** The services `createServices` builds, by name (mirrors `Services` without importing it: no cycle). */
interface ServiceShapes {
  records: RecordService;
  pending: PendingService;
  history: HistoryService;
  views: ViewService;
  packSettings: PackSettingsService;
  userSettings: UserSettingsService;
}

/** Service reads, per service. Everything else is a write for this purpose. */
export const READ_SERVICE_METHODS = {
  records: ["getSchema", "get", "list", "listActive", "countsByPack", "search", "getContext", "connections"],
  pending: ["list", "countPending"],
  history: ["list", "recentActivity"],
  views: ["getView"],
  packSettings: ["list"],
  userSettings: ["get"],
} as const satisfies { [K in keyof ServiceShapes]: readonly MethodName<ServiceShapes[K]>[] };

/** MediaService reads: serving a photo, usage and Settings → Storage. */
export const MEDIA_READ_METHODS = [
  "open",
  "usage",
  "storage",
  "usageOf",
] as const satisfies readonly MethodName<MediaService>[];

/** LinkPreviewService reads: the stored preview (never a fetch). */
export const LINK_PREVIEW_READ_METHODS = ["get"] as const satisfies readonly MethodName<LinkPreviewService>[];

/** CoverService reads: the stored covers (never a lookup). */
export const COVER_READ_METHODS = ["get", "listFor"] as const satisfies readonly MethodName<CoverService>[];

function denyingRepo<T extends object>(name: string, repo: T, reads: readonly string[]): T {
  const allowed = new Set(reads);
  return new Proxy(repo, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (typeof prop === "string" && allowed.has(prop)) {
        return (value as (...a: unknown[]) => unknown).bind(target);
      }
      return () => Promise.reject(new ReadOnlyError(`${name}.${String(prop)}`));
    },
  });
}

/** The tenant's repos with only their read methods callable. Repos not listed are not handed out. */
export function readOnlyRepos(repos: TenantRepos): TenantRepos {
  const wrap = <K extends keyof TenantRepos>(key: K): TenantRepos[K] =>
    denyingRepo(key, repos[key], READ_REPO_METHODS[key]);
  return {
    covers: wrap("covers"),
    links: wrap("links"),
    linkPreviews: wrap("linkPreviews"),
    media: wrap("media"),
    records: wrap("records"),
    revisions: wrap("revisions"),
    pending: wrap("pending"),
    viewConfigs: wrap("viewConfigs"),
    packSettings: wrap("packSettings"),
    userSettings: wrap("userSettings"),
  };
}

/** A UnitOfWork whose tenant transactions can only read (layer 2). */
export function readOnlyUnitOfWork(inner: UnitOfWork): UnitOfWork {
  return {
    forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
      return inner.forTenant(userId, (repos) => fn(readOnlyRepos(repos)));
    },
  };
}

/**
 * Layer 1: `service` with only `reads` callable. Any other method resolves to
 * `{ ok: false, error: READ_ONLY_DEMO }` without running (every write method returns a Result).
 * Non-function members (e.g. `limits`) pass through.
 */
export function readOnlyService<T extends object>(service: T, reads: readonly string[]): T {
  const allowed = new Set(reads);
  return new Proxy(service, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (typeof prop === "string" && allowed.has(prop)) {
        return (value as (...a: unknown[]) => unknown).bind(target);
      }
      return () => Promise.resolve(err(readOnlyRefusal()));
    },
  });
}
