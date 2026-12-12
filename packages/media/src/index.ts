// @core/media — adapters for the media ports (spec 07): local filesystem, Cloudflare R2 and Vercel Blob stores,
// the sharp image processor, and the Zod-parsed media configuration. Server-only (Node APIs, sharp).
import type { MediaStore } from "@core/domain";
import type { MediaConfig } from "./config.ts";
import { LocalMediaStore } from "./local-store.ts";
import { R2MediaStore } from "./r2-store.ts";
import { VercelBlobMediaStore } from "./vercel-blob-store.ts";

export {
  type MediaConfig,
  MediaConfigError,
  mediaImageOrigin,
  parseMediaConfig,
  r2Origin,
} from "./config.ts";
export * from "./covers/index.ts";
export * from "./link-fetch/index.ts";
export { LocalMediaStore } from "./local-store.ts";
export { R2_OBJECT_CACHE_CONTROL, R2MediaStore, type R2Options } from "./r2-store.ts";
export { SharpImageProcessor, WEBP_OPTIONS } from "./sharp-processor.ts";
export {
  BLOB_CACHE_MAX_AGE_SECONDS,
  type VercelBlobClient,
  VercelBlobMediaStore,
} from "./vercel-blob-store.ts";

/** The store the configuration selects. */
export function createMediaStore(config: MediaConfig): MediaStore {
  switch (config.store) {
    case "r2":
      return new R2MediaStore(config.r2);
    case "vercel-blob":
      return new VercelBlobMediaStore();
    case "local":
      return new LocalMediaStore(config.localDir);
  }
}
