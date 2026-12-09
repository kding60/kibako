import type { z } from "zod";
import { PackLintError } from "../errors.ts";
import { lintPack } from "./lint.ts";
import type { PackDefinition } from "./types.ts";

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/**
 * Validate a pack with lintPack (throws PackLintError on any issue) and return it frozen.
 * Plain-data parts (view, identity fields, migrations map) are frozen deeply; the Zod schema instance is
 * left as-is because Zod caches internals lazily on it.
 */
export function definePack<S extends z.ZodObject>(def: PackDefinition<S>): PackDefinition<S> {
  const issues = lintPack(def);
  if (issues.length > 0) throw new PackLintError(def.type, issues);
  deepFreeze(def.view);
  Object.freeze(def.identityFields);
  if (def.keywordFields) Object.freeze(def.keywordFields);
  if (def.migrations) Object.freeze(def.migrations);
  return Object.freeze({ ...def });
}
