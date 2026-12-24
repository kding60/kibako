// @core/domain: what a type's cards and page may say (ViewConfig), whether they fit its fields, and the
// pure rules for drawing them. Depends only on zod.
export { isPlainObject, type JsonObject } from "./json.ts";
export * from "./values.ts";
export * from "./views/index.ts";
