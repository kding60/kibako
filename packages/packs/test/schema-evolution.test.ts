// Stored records outlive schema changes. A change to a pack's structure (fields, types, enums,
// limits, patterns, required keys) breaks every later edit, revert and approval of records already
// saved — while seed and tests stay green. So every shape is pinned by `type@version`.
//
// Changed a pack schema and this fails?
//   1. Is it purely additive and optional? Still bump: the pin is for the stored-data contract.
//   2. Bump the pack's `version` and add `migrations[newVersion]` that upcasts stored data.
//   3. Add the new `type@version` line below. Never edit or delete an existing line, never rename a
//      pack `type`, schema key or enum value (rename `displayName`/labels instead).
// Descriptions, titles and examples are not part of the fingerprint: copy edits need no bump.
import { createHash } from "node:crypto";
import { createPackRegistry } from "@core/domain";
import { describe, expect, it } from "vitest";
import { defaultPacks } from "../src/index.ts";
import { shelfKindFields } from "../src/shelf/schema.ts";

const PINNED: Record<string, string> = {
  "relationships@1": "12896cd574019a63a8e1bd6c54b740c8dd60ce74cbfd843cdc2176ebe43e8845",
  "recipes@1": "7f5ccb9514ae1d72466044972a2eca8a7be551adcc4ccfcacce5e2295c0b29dc",
  "articles@1": "d167caf6ad58cb491f93acf55fa6cddef0126ff40ce81c4528b7bd6ce823a489",
  "articles@2": "79e34c462630b616144d24b09489a4d99781d5a3eaafdd65a9f32103f55bac8c",
  "shelf@1": "59795d5efeb7524801d795d23abd1058a2c70602c9bda7d1e6934a67cdc242e6",
  // 2026-12-11: `related` (links between records) in every pack.
  "relationships@2": "3c5cc65dabdc9548f9797b9179fc897b74596a7e16c82414e2daa689d911d095",
  "recipes@2": "0f201c9b558f260f379c55fda52bf77065dfaf94d31143b01aa2f488848ed795",
  "articles@3": "80ed107d4dbcca7d618ba75f9ae9456b74f775abbc0849cc765fce0540f7a7ed",
  "shelf@2": "361a956fcfd2787ff04f5a1a0c01b1fa83f0d4d709e73f123a25a7816903f860",
  // 2026-12-21: the Memory pack.
  "memory@1": "4e4c35b2769ba9a9b22288eaa0c0bf51dc967fd5a9dbe01d91fe62dab8e79bca",
};

const COPY_KEYS = new Set(["description", "title", "examples", "$comment"]);
/** Keys whose children are names (field names, defs), not schema annotations. */
const NAME_MAPS = new Set(["properties", "patternProperties", "$defs", "definitions"]);
function shape(node: unknown, namesHere = false): unknown {
  if (Array.isArray(node)) return node.map((n) => shape(n));
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node as Record<string, unknown>)
        .filter(([k]) => namesHere || !COPY_KEYS.has(k))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, namesHere ? shape(v) : shape(v, NAME_MAPS.has(k))]),
    );
  }
  return node;
}

const registry = createPackRegistry(defaultPacks);
const fingerprint = (type: string) =>
  createHash("sha256")
    .update(JSON.stringify(shape(registry.jsonSchema(type))))
    .digest("hex");

describe("pack schema evolution", () => {
  it.each(defaultPacks.map((p) => [`${p.type}@${p.version}`, p.type] as const))(
    "%s matches its pinned shape (changing a shape needs a version bump + migration)",
    (key, type) => {
      expect(
        PINNED[key],
        `no pin for ${key}: add it only together with migrations[${key.split("@")[1]}]`,
      ).toBeDefined();
      expect(fingerprint(type), `${key} changed shape without a version bump`).toBe(PINNED[key]);
    },
  );

  it("no pinned pack type disappears (renaming a type orphans every stored record)", () => {
    const pinnedTypes = new Set(Object.keys(PINNED).map((k) => k.split("@")[0] ?? k));
    const live = new Set(defaultPacks.map((p) => p.type));
    expect([...pinnedTypes].filter((t) => !live.has(t))).toEqual([]);
  });
});

// The kind-only rule (a refinement) is not in the JSON Schema the fingerprints read: pin it here.
// Making a field kind-only that wasn't, or narrowing its kind, can refuse records already stored:
// that needs a version bump and a migration, like any other shape change.
describe("shelf kind-only fields", () => {
  it("are pinned", () => {
    expect(shelfKindFields).toEqual({
      series: "book",
      series_number: "book",
      format: "book",
      narrator: "book",
      translator: "book",
      where_watched: "film",
      rewatches: "film",
      seasons: "show",
      platform: "game",
    });
  });
});
