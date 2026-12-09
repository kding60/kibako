import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  applyMergePatch,
  type CaptureMode,
  changedFields,
  classifyUpdate,
  createMergePatch,
  definePack,
  diffData,
  effectiveCaptureMode,
  flattenSearchText,
  isEmptyValue,
  MAX_SEARCH_TEXT_LENGTH,
  prepareUpdate,
  UnsafeKeyError,
} from "../src/index.ts";

describe("effectiveCaptureMode", () => {
  type Row = [CaptureMode, "auto" | "suggest" | undefined, ReturnType<typeof effectiveCaptureMode>];
  const table: Row[] = [
    ["auto", undefined, { mode: "auto" }],
    ["auto", "auto", { mode: "auto" }],
    ["auto", "suggest", { mode: "suggest", reason: "capture_mode_suggest" }],
    ["suggest", undefined, { mode: "suggest", reason: "capture_mode_suggest" }],
    ["suggest", "auto", { mode: "suggest", reason: "capture_mode_suggest" }],
    ["suggest", "suggest", { mode: "suggest", reason: "capture_mode_suggest" }],
    ["explicit", undefined, { mode: "suggest", reason: "explicit_pack" }],
    ["explicit", "auto", { mode: "auto" }],
    ["explicit", "suggest", { mode: "suggest", reason: "explicit_pack" }],
  ];

  it.each(table)("pack default %s, requested %s", (base, requested, expected) => {
    expect(effectiveCaptureMode(base, null, requested)).toEqual(expected);
  });

  it.each(table)("user setting %s overrides any pack default (requested %s)", (base, requested, expected) => {
    for (const packDefault of ["auto", "suggest", "explicit"] as const) {
      expect(effectiveCaptureMode(packDefault, base, requested)).toEqual(expected);
    }
  });
});

describe("classifyUpdate", () => {
  it("appending to an array is additive", () => {
    expect(classifyUpdate({ tags: ["a"] }, { tags: ["a", "b"] })).toEqual({
      additive: true,
      changedPaths: ["/tags"],
      destructivePaths: [],
    });
  });

  it("re-ordering an array is additive; multiset counts are respected", () => {
    expect(classifyUpdate({ tags: ["a", "b"] }, { tags: ["b", "a"] }).additive).toBe(true);
    expect(classifyUpdate({ tags: ["a", "a"] }, { tags: ["a", "b"] }).additive).toBe(false);
  });

  it("appending an object to an array of objects is additive; editing one is destructive", () => {
    const prev = { touchpoints: [{ date: "2026-01-01", summary: "Lunch" }] };
    expect(
      classifyUpdate(prev, { touchpoints: [...prev.touchpoints, { date: "2026-02-01", summary: "Call" }] })
        .additive,
    ).toBe(true);
    expect(classifyUpdate(prev, { touchpoints: [{ date: "2026-01-01", summary: "Dinner" }] })).toEqual({
      additive: false,
      changedPaths: ["/touchpoints"],
      destructivePaths: ["/touchpoints"],
    });
  });

  it("replacing an array is destructive", () => {
    expect(classifyUpdate({ tags: ["a", "b"] }, { tags: ["c"] })).toEqual({
      additive: false,
      changedPaths: ["/tags"],
      destructivePaths: ["/tags"],
    });
  });

  it.each([undefined, null, "", [], {}])("setting an empty field (%j) is additive", (empty) => {
    expect(classifyUpdate({ name: "A", notes: empty }, { name: "A", notes: "hello" })).toEqual({
      additive: true,
      changedPaths: ["/notes"],
      destructivePaths: [],
    });
  });

  it("changing a scalar is destructive (including booleans and dates)", () => {
    expect(classifyUpdate({ company: "Acme" }, { company: "Globex" }).destructivePaths).toEqual(["/company"]);
    expect(classifyUpdate({ done: false }, { done: true }).additive).toBe(false);
    expect(
      classifyUpdate({ last_contact_date: "2026-01-01" }, { last_contact_date: "2026-02-01" }).additive,
    ).toBe(false);
  });

  it("a type change is destructive", () => {
    expect(classifyUpdate({ servings: 2 }, { servings: "2" }).additive).toBe(false);
  });

  it("removing a key is destructive", () => {
    expect(classifyUpdate({ name: "A", company: "Acme" }, { name: "A" })).toEqual({
      additive: false,
      changedPaths: ["/company"],
      destructivePaths: ["/company"],
    });
  });

  it("adding a new key is additive", () => {
    expect(classifyUpdate({ name: "A" }, { name: "A", role: "CTO" })).toEqual({
      additive: true,
      changedPaths: ["/role"],
      destructivePaths: [],
    });
  });

  it("recurses into nested objects", () => {
    const prev = { macros: { calories: 500, protein_g: 20 } };
    expect(classifyUpdate(prev, { macros: { calories: 500, protein_g: 20, fat_g: 10 } })).toEqual({
      additive: true,
      changedPaths: ["/macros/fat_g"],
      destructivePaths: [],
    });
    expect(classifyUpdate(prev, { macros: { calories: 450, protein_g: 20 } })).toEqual({
      additive: false,
      changedPaths: ["/macros/calories"],
      destructivePaths: ["/macros/calories"],
    });
    expect(classifyUpdate(prev, {}).destructivePaths).toEqual(["/macros"]);
  });

  it("reports no changes for equal data and mixes additive with destructive paths", () => {
    expect(classifyUpdate({ a: 1, b: [1] }, { a: 1, b: [1] })).toEqual({
      additive: true,
      changedPaths: [],
      destructivePaths: [],
    });
    const mixed = classifyUpdate({ a: "x", tags: ["t"] }, { a: "y", tags: ["t", "u"], c: 1 });
    expect(mixed).toEqual({ additive: false, changedPaths: ["/a", "/tags", "/c"], destructivePaths: ["/a"] });
  });

  it("escapes JSON Pointer tokens", () => {
    expect(classifyUpdate({ "a/b": 1 }, { "a/b": 2 }).changedPaths).toEqual(["/a~1b"]);
  });
});

describe("applyMergePatch", () => {
  // RFC 7386 Appendix A
  const examples: Array<[unknown, unknown, unknown]> = [
    [{ a: "b" }, { a: "c" }, { a: "c" }],
    [{ a: "b" }, { b: "c" }, { a: "b", b: "c" }],
    [{ a: "b" }, { a: null }, {}],
    [{ a: "b", b: "c" }, { a: null }, { b: "c" }],
    [{ a: ["b"] }, { a: "c" }, { a: "c" }],
    [{ a: "c" }, { a: ["b"] }, { a: ["b"] }],
    [{ a: { b: "c" } }, { a: { b: "d", c: null } }, { a: { b: "d" } }],
    [{ a: [{ b: "c" }] }, { a: [1] }, { a: [1] }],
    [
      ["a", "b"],
      ["c", "d"],
      ["c", "d"],
    ],
    [{ a: "b" }, ["c"], ["c"]],
    [{ a: "foo" }, null, null],
    [{ a: "foo" }, "bar", "bar"],
    [{ e: null }, { a: 1 }, { e: null, a: 1 }],
    [[1, 2], { a: "b", c: null }, { a: "b" }],
    [{}, { a: { bb: { ccc: null } } }, { a: { bb: {} } }],
  ];

  it.each(examples)("RFC 7386 A: %j + %j", (target, patch, expected) => {
    expect(applyMergePatch(target, patch)).toEqual(expected);
  });

  it("never mutates target or patch, and does not alias patch arrays", () => {
    const target = { a: { b: 1 }, list: [1] };
    const patch = { a: { c: 2 }, list: [2, 3] };
    const result = applyMergePatch(target, patch);
    expect(target).toEqual({ a: { b: 1 }, list: [1] });
    expect(patch).toEqual({ a: { c: 2 }, list: [2, 3] });
    expect(result).toEqual({ a: { b: 1, c: 2 }, list: [2, 3] });
    (result.list as number[]).push(4);
    expect(patch.list).toEqual([2, 3]);
  });

  it("never shares mutable structure with target: untouched branches are copies", () => {
    const target = { keep: { deep: { n: 1 } }, list: [{ a: 1 }], touched: { x: 1 } };
    const result = applyMergePatch(target, { touched: { y: 2 } });
    expect(result).toEqual({ keep: { deep: { n: 1 } }, list: [{ a: 1 }], touched: { x: 1, y: 2 } });
    expect(result.keep).not.toBe(target.keep);
    expect(result.list).not.toBe(target.list);
    (result.keep as { deep: { n: number } }).deep.n = 99;
    (result.list as Array<{ a: number }>).forEach((item) => {
      item.a = 99;
    });
    (result.touched as Record<string, number>).x = 99;
    expect(target).toEqual({ keep: { deep: { n: 1 } }, list: [{ a: 1 }], touched: { x: 1 } });
    // ...and the other way round: mutating the target later does not leak into the result
    target.keep.deep.n = 42;
    expect((result.keep as { deep: { n: number } }).deep.n).toBe(99);
    // an empty patch still returns a copy
    const same = applyMergePatch(target, {});
    expect(same).toEqual(target);
    expect(same).not.toBe(target);
    expect(same.keep).not.toBe(target.keep);
  });

  it("UnsafeKeyError carries the JSON Pointer of the offending key", () => {
    try {
      applyMergePatch({}, JSON.parse('{"a":{"b/c":{"__proto__":{}}}}'));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(UnsafeKeyError);
      expect((error as UnsafeKeyError).path).toBe("/a/b~1c/__proto__");
    }
  });

  it.each([
    '{"__proto__":{"polluted":true}}',
    '{"constructor":{"prototype":{"polluted":true}}}',
    '{"prototype":1}',
    '{"a":{"b":{"__proto__":null}}}',
  ])("throws UnsafeKeyError for %s", (json) => {
    expect(() => applyMergePatch({ a: { b: {} } }, JSON.parse(json))).toThrow(UnsafeKeyError);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("createMergePatch (RFC 7386 inverse)", () => {
  // [from, to, expected patch]
  const cases: Array<[Record<string, unknown>, Record<string, unknown>, Record<string, unknown>]> = [
    [{ a: "b" }, { a: "c" }, { a: "c" }],
    [{ a: "b" }, { a: "b", b: "c" }, { b: "c" }],
    [{ a: "b", b: "c" }, { b: "c" }, { a: null }],
    [{ a: ["b"] }, { a: "c" }, { a: "c" }],
    [{ a: "c" }, { a: ["b"] }, { a: ["b"] }],
    [{ a: { b: "c" } }, { a: { b: "d" } }, { a: { b: "d" } }],
    [{ a: { b: "c", c: 1 } }, { a: { b: "c" } }, { a: { c: null } }],
    [{ a: [{ b: "c" }] }, { a: [1] }, { a: [1] }],
    [{ list: [1, 2, 3] }, { list: [1, 3] }, { list: [1, 3] }], // arrays are replaced whole
    [{ e: null }, { e: null, a: 1 }, { a: 1 }],
    [{ e: null }, {}, { e: null }],
    [
      { a: { deep: { x: 1, y: 2 } } },
      { a: { deep: { x: 1 }, z: true } },
      { a: { deep: { y: null }, z: true } },
    ],
    [{ a: 1, b: [1] }, { a: 1, b: [1] }, {}],
    [{}, { a: { bb: { ccc: 1 } } }, { a: { bb: { ccc: 1 } } }],
    [{ a: { b: 1 } }, { a: 5 }, { a: 5 }],
    [{ a: 5 }, { a: { b: 1 } }, { a: { b: 1 } }],
    [{ a: undefined, b: 1 }, { b: 1, c: undefined }, {}],
  ];

  it.each(cases)("%j → %j", (from, to, expected) => {
    const patch = createMergePatch(from, to);
    expect(patch).toEqual(expected);
    // Round trip: applying the patch to `from` yields exactly `to`.
    expect(applyMergePatch(from, patch)).toEqual(to);
  });

  it("round-trips realistic record data (nested objects, arrays of objects, removals)", () => {
    const from = {
      name: "Sarah",
      company: "Acme",
      interests: ["jazz", "climbing"],
      gift_ideas: [{ idea: "Book", purchased: false }],
      address: { city: "Lisbon", zip: "1000", geo: { lat: 1, lng: 2 } },
    };
    const to = {
      name: "Sarah J",
      interests: ["jazz"],
      gift_ideas: [{ idea: "Book", purchased: true }],
      address: { city: "Porto", geo: { lat: 1, lng: 2 } },
      notes: "new",
    };
    const patch = createMergePatch(from, to);
    expect(patch).toEqual({
      name: "Sarah J",
      company: null,
      interests: ["jazz"],
      gift_ideas: [{ idea: "Book", purchased: true }],
      address: { city: "Porto", zip: null },
      notes: "new",
    });
    expect(applyMergePatch(from, patch)).toEqual(to);
  });

  it("is pure: never mutates its inputs and never aliases `to`", () => {
    const from = { a: { b: 1 }, list: [1] };
    const to = { a: { b: 2 }, list: [{ x: 1 }] };
    const patch = createMergePatch(from, to);
    expect(from).toEqual({ a: { b: 1 }, list: [1] });
    expect(to).toEqual({ a: { b: 2 }, list: [{ x: 1 }] });
    expect(patch.list).not.toBe(to.list);
    (patch.list as Array<{ x: number }>)[0] = { x: 99 };
    expect(to.list[0]).toEqual({ x: 1 });
  });

  it("documented RFC 7386 limitation: a null value inside `to` cannot be expressed (it means removal)", () => {
    const patch = createMergePatch({ a: 1 }, { a: null });
    expect(patch).toEqual({ a: null });
    expect(applyMergePatch({ a: 1 }, patch)).toEqual({});
  });
});

describe("flattenSearchText", () => {
  it("joins string leaves and numbers depth-first, skipping booleans and nulls", () => {
    expect(
      flattenSearchText({
        title: "Pad Thai",
        servings: 2,
        bookmarked: true,
        empty: null,
        ingredients: [{ item: "noodles", quantity: 200, unit: "g" }],
        macros: { calories: 550 },
      }),
    ).toBe("Pad Thai 2 noodles 200 g 550");
  });

  it("caps the text at 20k characters", () => {
    const text = flattenSearchText({ a: "x".repeat(15_000), b: "y".repeat(15_000) });
    expect(text).toHaveLength(MAX_SEARCH_TEXT_LENGTH);
  });
});

describe("prepareUpdate (spec 03 §4.1 step 3)", () => {
  const giftPack = definePack({
    type: "people",
    version: 2,
    displayName: "People",
    description: "People.",
    icon: "users",
    captureMode: "auto",
    schema: z
      .object({
        name: z.string().trim().min(1),
        nickname: z.string().optional(),
        gift_ideas: z
          .array(z.object({ idea: z.string().min(1), purchased: z.boolean().default(false) }).strict())
          .default([]),
      })
      .strict(),
    identityFields: ["name"],
    titleField: "name",
    skill: "# People",
    view: {
      collection: { default_layout: "table", table: { columns: [{ field: "data.name" }] } },
      detail: { header: { title: "data.name" }, layout: "one_column", main: [] },
    },
    // v1 stored `nick`; v2 renamed it to `nickname`
    migrations: {
      1: (data) => {
        const { nick, ...rest } = data as Record<string, unknown>;
        return nick === undefined ? rest : { ...rest, nickname: nick };
      },
    },
  });
  const stored = { data: { name: "Sarah", gift_ideas: [{ idea: "x", purchased: false }] }, schemaVersion: 2 };

  it("classifies the gate's parsed output: re-sent list omitting a defaulted key is additive", () => {
    const patch = { gift_ideas: [{ idea: "x" }, { idea: "y" }] };
    // The raw merge looks destructive ({idea:"x"} is not deep-equal to {idea:"x", purchased:false})...
    expect(classifyUpdate(stored.data, applyMergePatch(stored.data, patch)).additive).toBe(false);
    // ...but the gate fills in purchased:false, so on parsed output the old element survives.
    const res = prepareUpdate(giftPack, stored, patch);
    expect(res).toMatchObject({
      ok: true,
      changed: true,
      schemaVersion: 2,
      next: {
        name: "Sarah",
        gift_ideas: [
          { idea: "x", purchased: false },
          { idea: "y", purchased: false },
        ],
      },
      classification: { additive: true, changedPaths: ["/gift_ideas"], destructivePaths: [] },
    });
  });

  it("still flags real removals and edits as destructive", () => {
    const res = prepareUpdate(giftPack, stored, { gift_ideas: [{ idea: "x", purchased: true }] });
    expect(res).toMatchObject({
      ok: true,
      classification: { additive: false, destructivePaths: ["/gift_ideas"] },
    });
  });

  it("reports no effective change (e.g. re-sending stored values, or trimmed-equal strings)", () => {
    const res = prepareUpdate(giftPack, stored, { name: "  Sarah ", gift_ideas: [{ idea: "x" }] });
    expect(res).toMatchObject({ ok: true, changed: false, classification: { changedPaths: [] } });
  });

  it("upcasts stored data before merging and classifying", () => {
    const res = prepareUpdate(
      giftPack,
      { data: { name: "Sarah", nick: "S", gift_ideas: [] }, schemaVersion: 1 },
      {
        name: "Sarah",
      },
    );
    expect(res).toMatchObject({
      ok: true,
      previous: { name: "Sarah", nickname: "S", gift_ideas: [] },
      next: { name: "Sarah", nickname: "S", gift_ideas: [] },
      schemaVersion: 2,
      changed: false,
    });
  });

  it("returns gate errors for an invalid merged result, and does not mutate inputs", () => {
    const current = structuredClone(stored);
    const res = prepareUpdate(giftPack, current, { name: "", extra: 1 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.map((e) => [e.path, e.code])).toEqual([
      ["/extra", "unrecognized_keys"],
      ["/name", "too_small"],
    ]);
    expect(res.hint).toContain("get_schema('people')");
    expect(current).toEqual(stored);
  });

  it("turns an unsafe patch key into a gate error instead of throwing", () => {
    const res = prepareUpdate(
      giftPack,
      stored,
      JSON.parse('{"gift_ideas":null,"x":{"__proto__":{"polluted":1}}}'),
    );
    expect(res).toEqual({
      ok: false,
      errors: [
        { path: "/x/__proto__", code: "unsafe_key", message: 'Field name "__proto__" is not allowed.' },
      ],
      hint: expect.stringContaining("Fix the 1 listed field"),
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("create noise: changedFields / diffData with no previous data (E2E review)", () => {
  it("isEmptyValue covers undefined, null, blank strings, false, [], {} and objects of empties", () => {
    for (const v of [undefined, null, "", "  ", false, [], {}, { a: [], b: "" }]) {
      expect(isEmptyValue(v), JSON.stringify(v)).toBe(true);
    }
    for (const v of [0, true, "x", [0], { a: 1 }, [null]])
      expect(isEmptyValue(v), JSON.stringify(v)).toBe(false);
  });

  it("changedFields(null, data) lists only non-empty keys; updates still report every difference", () => {
    const created = { title: "Pad Thai", tags: [], bookmarked: false, notes: "", rating: 0, macros: {} };
    expect(changedFields(null, created)).toEqual(["rating", "title"]);
    expect(changedFields(created, null)).toEqual(["rating", "title"]);
    expect(changedFields({ tags: ["a"], done: true }, { tags: [], done: false })).toEqual(["done", "tags"]);
  });

  it("diffData(null, data) skips empty values (nested too) and never yields an empty 'after'", () => {
    const diff = diffData(null, {
      title: "Pad Thai",
      tags: [],
      bookmarked: false,
      source_url: "",
      macros: { calories: 500, protein: null },
    });
    expect(diff).toEqual([
      { path: "/macros", before: null, after: { calories: 500, protein: null } },
      { path: "/title", before: null, after: "Pad Thai" },
    ]);
    // Updates are unchanged: clearing a field is still reported.
    expect(diffData({ tags: ["a"] }, { tags: [] })).toEqual([{ path: "/tags", before: ["a"], after: [] }]);
  });
});
