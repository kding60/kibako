import "server-only";
import { randomUUID } from "node:crypto";
import {
  type Access,
  type Clock,
  type CoverService,
  createCoverService,
  createLinkPreviewService,
  createMediaService,
  createPackRegistry,
  createServices,
  type IdGenerator,
  type LinkPreviewService,
  type MediaService,
  type PackRegistry,
  type Services,
} from "@core/domain";
import {
  createCoverFinder,
  createDisabledCoverFinder,
  createDisabledLinkFetcher,
  createMediaStore,
  createSafeLinkFetcher,
  Parse5MetaReader,
  SharpImageProcessor,
} from "@core/media";
import { defaultPacks } from "@core/packs";
import { after } from "next/server";
import { getAppUnitOfWork } from "./db.ts";
import { getEnv, getMediaConfig } from "./env.ts";
import { type Principal, SYSTEM_PRINCIPAL } from "./principal.ts";

/**
 * Composition root (spec 00 §4.2). Lazily wires createServices() with the guarded
 * DrizzleUnitOfWork (app_user connection), defaultPacks, system clock/ids and APP_URL.
 *
 * Every getter takes the request's principal (spec 09 D4): a read-only principal (the public demo)
 * gets services built with `access: "read-only"`, which refuse every write in the domain. There are
 * two singletons of each, never a per-request instance.
 */
const systemClock: Clock = { now: () => new Date() };
const uuidIds: IdGenerator = { uuid: () => randomUUID() };

interface Wired {
  services?: Services;
  media?: MediaService;
  linkPreviews?: LinkPreviewService;
  covers?: CoverService;
}
const wired: Record<Access, Wired> = { "read-write": {}, "read-only": {} };
let packs: PackRegistry | undefined;

function accessOf(principal: Principal): Access {
  return principal.readOnly ? "read-only" : "read-write";
}

function getPacks(): PackRegistry {
  packs ??= createPackRegistry(defaultPacks);
  return packs;
}

/** Logs without user data (no URL, no record id): a class name at most. */
function logQuietly(message: string): void {
  console.warn(`[link-preview] ${message}`);
}

/**
 * Background work after a committed write (spec 08 L3): `after()` runs it once the response has
 * been sent (server actions, route handlers incl. /api/mcp), so a slow site never slows a save or
 * an MCP call. Outside a request scope (scripts) it runs detached.
 */
export function scheduleAfterResponse(task: () => Promise<unknown>): void {
  const run = () => task().catch(() => logQuietly("background task failed"));
  try {
    after(run);
  } catch {
    void run();
  }
}

export function getServices(principal: Principal): Services {
  const access = accessOf(principal);
  const w = wired[access];
  w.services ??= createServices({
    uow: getAppUnitOfWork(),
    packs: getPacks(),
    clock: systemClock,
    ids: uuidIds,
    appUrl: getEnv().APP_URL,
    access,
    // The sync writes a system photo for the record's owner: it is background work, not the visitor's.
    onRecordWritten: (userId, recordId) => {
      scheduleAfterResponse(() => getLinkPreviewService(SYSTEM_PRINCIPAL).syncAfterWrite(userId, recordId));
      scheduleAfterResponse(() => getCoverService(SYSTEM_PRINCIPAL).syncAfterWrite(userId, recordId));
    },
    onListenerError: () => logQuietly("post-commit listener failed"),
  });
  return w.services;
}

/**
 * Photo uploads (spec 07): the configured store (local folder or R2), sharp, and the record service
 * for removing a photo through the normal user write path. Config errors surface on first use.
 */
export function getMediaService(principal: Principal): MediaService {
  const access = accessOf(principal);
  const w = wired[access];
  if (!w.media) {
    const config = getMediaConfig();
    w.media = createMediaService({
      uow: getAppUnitOfWork(),
      packs: getPacks(),
      clock: systemClock,
      ids: uuidIds,
      store: createMediaStore(config),
      processor: new SharpImageProcessor(),
      records: getServices(principal).records,
      limits: { quotaBytes: config.quotaBytes },
      access,
    });
  }
  return w.media;
}

/**
 * Link previews (spec 08): the SSRF-hardened fetcher (or none, `LINK_PREVIEWS=off`), the parse5
 * reader and the media pipeline. It gets the raw UnitOfWork, not the notifying one, so its own
 * system photo write does not schedule another sync.
 */
export function getLinkPreviewService(principal: Principal): LinkPreviewService {
  const access = accessOf(principal);
  const w = wired[access];
  w.linkPreviews ??= createLinkPreviewService({
    uow: getAppUnitOfWork(),
    packs: getPacks(),
    clock: systemClock,
    fetcher: getEnv().LINK_PREVIEWS === "off" ? createDisabledLinkFetcher() : createSafeLinkFetcher(),
    reader: new Parse5MetaReader(),
    media: getMediaService(principal),
    log: logQuietly,
    enabled: getEnv().LINK_PREVIEWS !== "off",
    access,
  });
  return w.linkPreviews;
}

/**
 * Covers (2026-12-11): Open Library and TVmaze lookups after a save (or none, `COVERS=off`). Only a
 * link is kept; the person's browser loads the image from the provider.
 */
export function getCoverService(principal: Principal): CoverService {
  const access = accessOf(principal);
  const w = wired[access];
  w.covers ??= createCoverService({
    uow: getAppUnitOfWork(),
    packs: getPacks(),
    clock: systemClock,
    finder: getEnv().COVERS === "off" ? createDisabledCoverFinder() : createCoverFinder(),
    enabled: getEnv().COVERS !== "off",
    log: (message) => console.warn(`[covers] ${message}`),
    access,
  });
  return w.covers;
}
