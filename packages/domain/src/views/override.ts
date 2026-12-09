// Per-user view overrides: deep-partial ViewConfig, merged onto the pack default (spec 01 §2).
import { z } from "zod";
import { isPlainObject, isUnsafeKey, toJsonPointer } from "../json.ts";
import { type ViewConfig, viewConfigSchema, viewConfigShapeSchema } from "./schema.ts";

/**
 * Objects become partial (recursively); arrays and scalars are kept whole (arrays are replaced on merge).
 * Keys that are optional in T also accept `null`, which deletes the key from the base (RFC 7386 style).
 */
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<Exclude<T[K], undefined>> | (undefined extends T[K] ? null : never) }
    : T;

export type ViewOverride = DeepPartial<z.infer<typeof viewConfigShapeSchema>>;

export interface ViewConfigIssue {
  /** JSON Pointer into the override / resolved config. */
  path: string;
  message: string;
}

function deepPartialStrict(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodObject) {
    const shape: Record<string, z.ZodType> = {};
    for (const [key, value] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
      if (value instanceof z.ZodOptional) {
        // Optional in the base → the override may delete it with null.
        shape[key] = deepPartialStrict(value.unwrap() as z.ZodType)
          .nullable()
          .optional();
      } else {
        shape[key] = deepPartialStrict(value).optional();
      }
    }
    return z.strictObject(shape);
  }
  return schema;
}

/**
 * Strict deep partial of ViewConfig. Arrays inside it are complete (they replace the base array).
 * `null` at a key that is optional in ViewConfig deletes that key from the base; required keys
 * (e.g. `detail.layout`) cannot be nulled.
 */
export const viewOverrideSchema = deepPartialStrict(viewConfigShapeSchema) as z.ZodType<ViewOverride>;

function mergeDeep(base: unknown, override: unknown): unknown {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (isUnsafeKey(key)) continue;
    if (value === null) delete out[key];
    else out[key] = mergeDeep(base[key], value);
  }
  return out;
}

function issuesOf(error: z.ZodError, prefix: string): ViewConfigIssue[] {
  return error.issues.map((issue) => ({
    path: toJsonPointer(issue.path),
    message: prefix + issue.message,
  }));
}

/**
 * Merge a stored override onto the pack's default view (objects merged, arrays replaced, `null` deletes
 * a key — e.g. `{ detail: { layout: "one_column", sidebar: null } }`) and re-validate.
 * A missing override returns the base. An invalid override (or an invalid merge result) returns the base
 * unchanged together with the problems, so a broken override can never break a page.
 */
export function resolveViewConfig(
  base: ViewConfig,
  override: unknown,
): { view: ViewConfig; errors: ViewConfigIssue[] } {
  if (override === null || override === undefined) return { view: base, errors: [] };
  const parsedOverride = viewOverrideSchema.safeParse(override);
  if (!parsedOverride.success) {
    return { view: base, errors: issuesOf(parsedOverride.error, "Invalid override: ") };
  }
  const merged = viewConfigSchema.safeParse(mergeDeep(base, parsedOverride.data));
  if (!merged.success) {
    return { view: base, errors: issuesOf(merged.error, "Override produces an invalid view: ") };
  }
  return { view: merged.data, errors: [] };
}
