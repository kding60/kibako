// Trim a record's data to what a collection view reads (2026-12-07). The collection pages hand
// every record of a pack to the browser (attention groups need the whole pack), so a person's long
// touchpoint log should travel as its dates only, not as thousands of summaries.
import { isPlainObject } from "../json.ts";
import { fieldRefSegments } from "./get-field.ts";
import { collectCollectionUses } from "./refs.ts";
import type { CollectionSpec } from "./schema.ts";

/** Per top-level key: the whole value, or only these keys of each array item. */
type Plan = Map<string, true | Set<string>>;

function planFor(collection: CollectionSpec): Plan {
  const plan: Plan = new Map();
  for (const use of collectCollectionUses(collection)) {
    const top = fieldRefSegments(use.ref)?.[0];
    if (top === undefined) continue;
    const current = plan.get(top);
    if (current === true) continue;
    const nested = (fieldRefSegments(use.ref)?.length ?? 0) > 1;
    if (use.itemKeys.length === 0 || nested) {
      plan.set(top, true);
      continue;
    }
    const keys = current ?? new Set<string>();
    for (const k of use.itemKeys) keys.add(k.key);
    plan.set(top, keys);
  }
  return plan;
}

const plans = new WeakMap<CollectionSpec, Plan>();

/**
 * `data` with only the top-level fields the collection spec references (cards, table, board,
 * timeline, sections, highlights, sort). An array read only through item keys (a timeline's date, a
 * follow-up's label / due / done) keeps those keys of each item, in place, so item positions and
 * counts are unchanged. Values are not copied deeper than needed; nothing is invented.
 */
export function projectForCollection(
  data: Record<string, unknown>,
  collection: CollectionSpec,
): Record<string, unknown> {
  let plan = plans.get(collection);
  if (!plan) {
    plan = planFor(collection);
    plans.set(collection, plan);
  }
  const out: Record<string, unknown> = {};
  for (const [key, keep] of plan) {
    if (!Object.hasOwn(data, key)) continue;
    const value = data[key];
    if (keep === true || !Array.isArray(value)) {
      out[key] = value;
      continue;
    }
    out[key] = value.map((item) =>
      isPlainObject(item)
        ? Object.fromEntries([...keep].filter((k) => Object.hasOwn(item, k)).map((k) => [k, item[k]]))
        : item,
    );
  }
  return out;
}
