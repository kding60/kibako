import { describe, expect, it } from "vitest";
import {
  type CardSpec,
  collectFieldRefs,
  getField,
  resolveViewConfig,
  type ViewConfig,
  viewConfigSchema,
  viewOverrideSchema,
} from "../src/index.ts";
import { sampleView } from "./fixtures/sample-pack.ts";

const clone = (v: ViewConfig): ViewConfig => structuredClone(v);

describe("viewConfigSchema", () => {
  it("accepts a complete view config", () => {
    expect(viewConfigSchema.safeParse(sampleView).success).toBe(true);
  });

  it("accepts board and timeline layouts with their specs", () => {
    const view = clone(sampleView);
    view.collection.default_layout = "board";
    view.collection.board = {
      group_by: "data.rating",
      columns: ["1", "5"],
      card: sampleView.collection.cards as CardSpec,
    };
    expect(viewConfigSchema.safeParse(view).success).toBe(true);
    view.collection.default_layout = "timeline";
    view.collection.timeline = { date_field: "data.title", title_field: "data.title" };
    expect(viewConfigSchema.safeParse(view).success).toBe(true);
  });

  const rejects: Array<[string, (v: Record<string, unknown> & ViewConfig) => void]> = [
    ["unknown top-level key", (v) => Object.assign(v, { extra: 1 })],
    ["unknown nested key", (v) => Object.assign(v.detail.header, { colour: "red" })],
    ["field ref without data. prefix", (v) => (v.detail.header.title = "title")],
    ["field ref with array index", (v) => (v.detail.header.title = "data.events.0")],
    ["field ref with uppercase", (v) => (v.detail.header.title = "data.Title")],
    [
      "unknown renderer",
      (v) => v.collection.table?.columns.push({ field: "data.title", renderer: "html" as "text" }),
    ],
    ["unknown block type", (v) => v.detail.main.push({ type: "iframe", field: "data.url" } as never)],
    [
      "button without label or icon",
      (v) => v.collection.cards?.body.push({ type: "button", action: { type: "delete" } }),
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
    ["default layout without its spec", (v) => (v.collection.default_layout = "board")],
    ["two_column without sidebar", (v) => delete v.detail.sidebar],
    ["one_column with sidebar", (v) => (v.detail.layout = "one_column")],
    [
      "invalid currency code",
      (v) => v.collection.table?.columns.push({ field: "data.rating", format: { currency: "usd" } }),
    ],
    [
      "sort on unknown pseudo-field",
      (v) => (v.collection.sort = { field: "title" as "updated_at", dir: "asc" }),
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
    expect(viewOverrideSchema.safeParse({ collection: { default_layout: "table" } }).success).toBe(true);
    expect(viewOverrideSchema.safeParse({ detail: { header: { subtitle: "data.notes" } } }).success).toBe(
      true,
    );
  });

  it("is strict at every level and keeps array elements complete", () => {
    expect(viewOverrideSchema.safeParse({ nope: 1 }).success).toBe(false);
    expect(viewOverrideSchema.safeParse({ collection: { nope: 1 } }).success).toBe(false);
    expect(
      viewOverrideSchema.safeParse({ collection: { table: { columns: [{ label: "x" }] } } }).success,
    ).toBe(false);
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
      collection: { default_layout: "table", table: { columns: [{ field: "data.rating" }] } },
      detail: { header: { subtitle: "data.notes" } },
    });
    expect(errors).toEqual([]);
    expect(view.collection.default_layout).toBe("table");
    expect(view.collection.table?.columns).toEqual([{ field: "data.rating" }]);
    expect(view.collection.cards).toEqual(sampleView.collection.cards);
    expect(view.detail.header).toEqual({
      title: "data.title",
      subtitle: "data.notes",
      badges: ["data.tags"],
    });
    expect(view.detail.main).toEqual(sampleView.detail.main);
  });

  it("does not mutate the base", () => {
    const before = structuredClone(sampleView);
    resolveViewConfig(sampleView, { detail: { header: { title: "data.notes" } } });
    expect(sampleView).toEqual(before);
  });

  it("falls back to the base with errors for an invalid override", () => {
    const res = resolveViewConfig(sampleView, { collection: { default_layout: "gallery" } });
    expect(res.view).toBe(sampleView);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors[0]?.path).toBe("/collection/default_layout");
  });

  it("falls back when the merged result is invalid (cross-field rule)", () => {
    const res = resolveViewConfig(sampleView, { collection: { default_layout: "board" } });
    expect(res.view).toBe(sampleView);
    expect(res.errors.map((e) => e.path)).toEqual(["/collection/board"]);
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

  it("null works at any depth for optional keys (header subtitle, preview, sort)", () => {
    const base = clone(sampleView);
    base.detail.header.subtitle = "data.notes";
    base.preview = structuredClone(sampleView.collection.cards as CardSpec);
    const { view, errors } = resolveViewConfig(base, {
      detail: { header: { subtitle: null } },
      preview: null,
      collection: { sort: null },
    });
    expect(errors).toEqual([]);
    expect(view.detail.header).toEqual({ title: "data.title", badges: ["data.tags"] });
    expect(view.preview).toBeUndefined();
    expect(view.collection.sort).toBeUndefined();
  });

  it("null on a required key is an invalid override; deleting the default layout's spec fails re-validation", () => {
    for (const bad of [
      { detail: { layout: null } },
      { collection: null },
      { detail: { header: { title: null } } },
    ]) {
      expect(viewOverrideSchema.safeParse(bad).success).toBe(false);
      const res = resolveViewConfig(sampleView, bad);
      expect(res.view).toBe(sampleView);
      expect(res.errors[0]?.message).toMatch(/^Invalid override: /);
    }
    const res = resolveViewConfig(sampleView, { collection: { cards: null } });
    expect(res.view).toBe(sampleView);
    expect(res.errors.map((e) => e.path)).toEqual(["/collection/cards"]);
  });

  it("refuses prototype-polluting overrides", () => {
    const res = resolveViewConfig(sampleView, JSON.parse('{"__proto__":{"polluted":true}}'));
    expect(res.view).toBe(sampleView);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("collectFieldRefs", () => {
  it("collects every distinct field ref in order", () => {
    expect(collectFieldRefs(sampleView)).toEqual([
      "data.title",
      "data.done",
      "data.tags",
      "data.macros.calories",
      "data.rating",
      "data.events",
      "data.notes",
      "data.ingredients",
      "data.url",
    ]);
  });

  it("ignores updated_at/created_at sort pseudo-fields", () => {
    const view = clone(sampleView);
    view.collection.sort = { field: "updated_at", dir: "desc" };
    expect(collectFieldRefs(view)).not.toContain("updated_at");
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
