// @core/media — adapters for the media ports (spec 07): local filesystem and Cloudflare R2 stores,
// the sharp image processor, and the Zod-parsed media configuration. Server-only (Node APIs, sharp).
import type { MediaStore } from "@core/domain";
import type { MediaConfig } from "./config.ts";
import { LocalMediaStore } from "./local-store.ts";
import { R2MediaStore } from "./r2-store.ts";

export {
  type MediaConfig,
  MediaConfigError,
  mediaImageOrigin,
  parseMediaConfig,
  r2Origin,
} from "./config.ts";
export * from "./link-fetch/index.ts";
export { LocalMediaStore } from "./local-store.ts";
export { R2_OBJECT_CACHE_CONTROL, R2MediaStore, type R2Options } from "./r2-store.ts";
export { SharpImageProcessor, WEBP_OPTIONS } from "./sharp-processor.ts";

/** The store the configuration selects. */
export function createMediaStore(config: MediaConfig): MediaStore {
  return config.store === "r2" ? new R2MediaStore(config.r2) : new LocalMediaStore(config.localDir);
}
