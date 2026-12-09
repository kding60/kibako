import "server-only";
import { randomUUID } from "node:crypto";
import {
  type Clock,
  createPackRegistry,
  createServices,
  type IdGenerator,
  LinkPreviewService,
  MediaService,
  type PackRegistry,
  type Services,
} from "@core/domain";
import {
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

/**
 * Composition root (spec 00 §4.2). Lazily wires createServices() with the guarded
 * DrizzleUnitOfWork (app_user connection), defaultPacks, system clock/ids and APP_URL.
 * M4b only imports getServices(); signature is fixed.
 */
const systemClock: Clock = { now: () => new Date() };
const uuidIds: IdGenerator = { uuid: () => randomUUID() };

let services: Services | undefined;
let packs: PackRegistry | undefined;
let media: MediaService | undefined;
let linkPreviews: LinkPreviewService | undefined;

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

export function getServices(): Services {
  services ??= createServices({
    uow: getAppUnitOfWork(),
    packs: getPacks(),
    clock: systemClock,
    ids: uuidIds,
    appUrl: getEnv().APP_URL,
    onRecordWritten: (userId, recordId) =>
      scheduleAfterResponse(() => getLinkPreviewService().syncAfterWrite(userId, recordId)),
    onListenerError: () => logQuietly("post-commit listener failed"),
  });
  return services;
}

/**
 * Photo uploads (spec 07): the configured store (local folder or R2), sharp, and the record service
 * for removing a photo through the normal user write path. Config errors surface on first use.
 */
export function getMediaService(): MediaService {
  if (!media) {
    const config = getMediaConfig();
    media = new MediaService({
      uow: getAppUnitOfWork(),
      packs: getPacks(),
      clock: systemClock,
      ids: uuidIds,
      store: createMediaStore(config),
      processor: new SharpImageProcessor(),
      records: getServices().records,
      limits: { quotaBytes: config.quotaBytes },
    });
  }
  return media;
}

/**
 * Link previews (spec 08): the SSRF-hardened fetcher (or none, `LINK_PREVIEWS=off`), the parse5
 * reader and the media pipeline. It gets the raw UnitOfWork, not the notifying one, so its own
 * system photo write does not schedule another sync.
 */
export function getLinkPreviewService(): LinkPreviewService {
  linkPreviews ??= new LinkPreviewService({
    uow: getAppUnitOfWork(),
    packs: getPacks(),
    clock: systemClock,
    fetcher: getEnv().LINK_PREVIEWS === "off" ? createDisabledLinkFetcher() : createSafeLinkFetcher(),
    reader: new Parse5MetaReader(),
    media: getMediaService(),
    log: logQuietly,
    enabled: getEnv().LINK_PREVIEWS !== "off",
  });
  return linkPreviews;
}
