import { describe, expect, it } from "vitest";
import { getField, resolveViewConfig, type ViewConfig, viewConfigSchema } from "../src/index.ts";
import { viewOverrideSchema } from "../src/views/override.ts";
import { collectFieldRefUses } from "../src/views/refs.ts";
import { sampleView } from "./fixtures/sample-type.ts";

const clone = (v: ViewConfig): ViewConfig => structuredClone(v);

describe("viewConfigSchema", () => {
  it("accepts a complete view config", () => {
    expect(viewConfigSchema.safeParse(sampleView).success).toBe(true);
  });

  const rejects: Array<[string, (v: Record<string, unknown> & ViewConfig) => void]> = [
    ["unknown top-level key", (v) => Object.assign(v, { extra: 1 })],
    ["unknown nested key", (v) => Object.assign(v.detail.header, { colour: "red" })],
    ["field ref without data. prefix", (v) => (v.detail.header.title = "title")],
    ["field ref with array index", (v) => (v.detail.header.title = "data.events.0")],
    ["field ref with uppercase", (v) => (v.detail.header.title = "data.Title")],
    [
      "unknown renderer",
      (v) =>
        v.detail.sidebar?.push({
          type: "key_value",
          fields: [{ field: "data.title", renderer: "html" as "text" }],
        }),
    ],
    ["unknown block type", (v) => v.detail.main.push({ type: "iframe", field: "data.url" } as never)],
    [
      "button without label or icon",
      (v) =>
        v.collection.cards?.body.push({ type: "button", action: { type: "open_url", field: "data.url" } }),
    ],
    [
      "patch_field toggle false",
      (v) =>
        v.collection.cards?.body.push({
          type: "button",
          label: "x",
          action: { type: "patch_field", field: "data.done", toggle: false },
        } as never),
    ],
    ["collection without cards", (v) => delete (v.collection as { cards?: unknown }).cards],
    ["two_column without sidebar", (v) => delete v.detail.sidebar],
    ["one_column with sidebar", (v) => (v.detail.layout = "one_column")],
    [
      "invalid currency code",
      (v) =>
        v.detail.sidebar?.push({
          type: "key_value",
          fields: [{ field: "data.rating", format: { currency: "usd" } }],
        }),
    ],
  ];
  it.each(rejects)("rejects %s", (_label, mutate) => {
    const view = clone(sampleView) as Record<string, unknown> & ViewConfig;
    mutate(view);
    expect(viewConfigSchema.safeParse(view).success).toBe(false);
  });
});

describe("viewOverrideSchema", () => {
  it("accepts deep partial objects", () => {
    expect(viewOverrideSchema.safeParse({}).success).toBe(true);
    expect(
      viewOverrideSchema.safeParse({ collection: { cards: { header: { title: "data.notes" } } } }).success,
    ).toBe(true);
    expect(viewOverrideSchema.safeParse({ detail: { header: { subtitle: "data.notes" } } }).success).toBe(
      true,
    );
  });

  it("is strict at every level and keeps array elements complete", () => {
    expect(viewOverrideSchema.safeParse({ nope: 1 }).success).toBe(false);
    expect(viewOverrideSchema.safeParse({ collection: { nope: 1 } }).success).toBe(false);
    expect(viewOverrideSchema.safeParse({ detail: { main: [{ type: "markdown" }] } }).success).toBe(false);
    expect(viewOverrideSchema.safeParse({ detail: { header: { title: "nope" } } }).success).toBe(false);
  });
});

describe("resolveViewConfig", () => {
  it("returns the base when there is no override", () => {
    expect(resolveViewConfig(sampleView, null)).toEqual({ view: sampleView, errors: [] });
    expect(resolveViewConfig(sampleView, undefined).view).toBe(sampleView);
  });

  it("deep-merges objects and replaces arrays", () => {
    const { view, errors } = resolveViewConfig(sampleView, {
      detail: { header: { subtitle: "data.notes" }, main: [{ type: "markdown", field: "data.notes" }] },
    });
    expect(errors).toEqual([]);
    expect(view.detail.main).toEqual([{ type: "markdown", field: "data.notes" }]);
    expect(view.collection.cards).toEqual(sampleView.collection.cards);
    expect(view.detail.header).toEqual({
      title: "data.title",
      subtitle: "data.notes",
      badges: ["data.tags"],
    });
    expect(view.detail.sidebar).toEqual(sampleView.detail.sidebar);
  });

  it("does not mutate the base", () => {
    const before = structuredClone(sampleView);
    resolveViewConfig(sampleView, { detail: { header: { title: "data.notes" } } });
    expect(sampleView).toEqual(before);
  });

  it("falls back to the base with errors for an invalid override", () => {
    const res = resolveViewConfig(sampleView, { detail: { layout: "gallery" } });
    expect(res.view).toBe(sampleView);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors[0]?.path).toBe("/detail/layout");
  });

  it("null deletes an optional key (RFC 7386 style): switch to one_column and drop the sidebar", () => {
    expect(sampleView.detail.layout).toBe("two_column");
    const override = { detail: { layout: "one_column", sidebar: null } };
    expect(viewOverrideSchema.safeParse(override).success).toBe(true);
    const { view, errors } = resolveViewConfig(sampleView, override);
    expect(errors).toEqual([]);
    expect(view.detail.layout).toBe("one_column");
    expect("sidebar" in view.detail).toBe(false);
    expect(view.detail.main).toEqual(sampleView.detail.main);
    // without the null the merge keeps the base sidebar and is invalid
    const kept = resolveViewConfig(sampleView, { detail: { layout: "one_column" } });
    expect(kept.view).toBe(sampleView);
    expect(kept.errors.map((e) => e.path)).toEqual(["/detail/sidebar"]);
  });

  it("null on a required key is an invalid override", () => {
    for (const bad of [
      { detail: { layout: null } },
      { collection: null },
      { detail: { header: { title: null } } },
      { collection: { cards: null } },
    ]) {
      expect(viewOverrideSchema.safeParse(bad).success).toBe(false);
      const res = resolveViewConfig(sampleView, bad);
      expect(res.view).toBe(sampleView);
      expect(res.errors[0]?.message).toMatch(/^Invalid override: /);
    }
  });

  it("refuses prototype-polluting overrides", () => {
    const res = resolveViewConfig(sampleView, JSON.parse('{"__proto__":{"polluted":true}}'));
    expect(res.view).toBe(sampleView);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("collectFieldRefUses", () => {
  it("finds every field a view names", () => {
    expect([...new Set(collectFieldRefUses(sampleView).map((u) => u.ref))]).toEqual([
      "data.title",
      "data.done",
      "data.tags",
      "data.macros.calories",
      "data.url",
      "data.events",
      "data.notes",
      "data.ingredients",
    ]);
  });
});

describe("getField", () => {
  const data = { title: "Soup", macros: { calories: 0 }, tags: ["a"], nil: null };

  it("reads nested paths", () => {
    expect(getField(data, "data.title")).toBe("Soup");
    expect(getField(data, "data.macros.calories")).toBe(0);
    expect(getField(data, "data.tags")).toEqual(["a"]);
    expect(getField(data, "data.nil")).toBeNull();
  });

  it("returns undefined on misses and malformed refs", () => {
    expect(getField(data, "data.missing")).toBeUndefined();
    expect(getField(data, "data.title.length")).toBeUndefined();
    expect(getField(data, "data.tags.length")).toBeUndefined();
    expect(getField(data, "data.nil.x")).toBeUndefined();
    expect(getField(data, "title")).toBeUndefined();
    expect(getField(data, "data")).toBeUndefined();
    expect(getField(data, "data..title")).toBeUndefined();
    expect(getField(null, "data.title")).toBeUndefined();
    expect(getField("str", "data.length")).toBeUndefined();
  });

  it.each([
    "data.__proto__",
    "data.constructor",
    "data.prototype",
    "data.macros.__proto__",
    "data.constructor.name",
  ])("refuses unsafe segment %s", (ref) => {
    const tricky = JSON.parse(
      '{"__proto__":{"x":1},"constructor":{"name":"evil"},"prototype":1,"macros":{}}',
    );
    expect(getField(tricky, ref)).toBeUndefined();
    expect(getField({}, ref)).toBeUndefined();
  });

  it("does not read inherited properties", () => {
    expect(getField({}, "data.hasOwnProperty")).toBeUndefined();
    expect(getField({}, "data.toString")).toBeUndefined();
  });
});
