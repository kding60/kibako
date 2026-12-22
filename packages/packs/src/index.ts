// @core/packs — the starter Domain Packs (spec 01 §4).
import type { PackDefinition } from "@core/domain";
import { articlesPack } from "./articles/index.ts";
import { memoryPack } from "./memory/index.ts";
import { recipesPack } from "./recipes/index.ts";
import { relationshipsPack } from "./relationships/index.ts";
import { shelfPack } from "./shelf/index.ts";

export { type ArticleData, articlesPack, articlesSchema } from "./articles/index.ts";
export { fixtures, type PackFixtures } from "./fixtures.ts";
export { type MemoryData, memoryKinds, memoryPack, memorySchema } from "./memory/index.ts";
export { type RecipeData, recipesPack, recipesSchema } from "./recipes/index.ts";
export {
  type RelationshipData,
  relationshipsPack,
  relationshipsSchema,
  relationshipTypes,
  touchpointChannels,
} from "./relationships/index.ts";
export { isoDate, isoDateOrMonthDay } from "./shared/dates.ts";
export { type ShelfData, shelfKinds, shelfPack, shelfSchema, shelfStatuses } from "./shelf/index.ts";

export const defaultPacks: readonly PackDefinition[] = [
  relationshipsPack,
  recipesPack,
  articlesPack,
  shelfPack,
  memoryPack,
];

/** Package name; referenced by the M0 web scaffold page (kept until M4b replaces that page). */
export const PACKS_PACKAGE = "@core/packs" as const;
