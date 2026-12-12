// @core/domain — pure TS: pack contract, ViewConfig, Validation Gate, write policy, ports.
// Depends only on zod. Test helpers live in the `@core/domain/testing` subpath.
// Internal helpers (JSON pointer/equality utils, edit distance, JSON-Schema walkers, field-ref
// segmenting) are deliberately NOT exported: import them by relative path inside this package.
export * from "./access/index.ts";
export * from "./covers/index.ts";
export * from "./demo/index.ts";
export * from "./errors.ts";
export * from "./link-preview/index.ts";
export * from "./media/index.ts";
export * from "./packs/index.ts";
export * from "./ports.ts";
export * from "./services/index.ts";
export * from "./validation/index.ts";
export * from "./views/index.ts";
export * from "./write-policy/index.ts";
