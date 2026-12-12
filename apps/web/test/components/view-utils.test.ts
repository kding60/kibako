import { recipesPack, relationshipsPack } from "@core/packs";
import { describe, expect, it } from "vitest";
import { subtitleParts, subtitleText } from "@/lib/view-utils/card";
import { formatQuantity, normalizeChecklist, scaleQuantity, toggleChecked } from "@/lib/view-utils/checklist";
import { formatDateValue, parseDateValue } from "@/lib/view-utils/dates";
import { capitalizeFirst, packLead, userFacingDescription } from "@/lib/view-utils/format";
import { safeHref } from "@/lib/view-utils/links";
import { cleanRecord, fieldKind, pointerLabel, topLevelMergePatch } from "@/lib/view-utils/schema-form";
import { sortRecords } from "@/lib/view-utils/sort";

describe("checklist scaling math", () => {
  it.each([
    [200, 0.5, 100],
    [200, 4, 800],
    [1.5, 0.5, 0.75],
    [0.333, 2, 0.67],
    [1 / 3, 4, 1.33],
    [2, 1, 2],
  ])("%d × %d = %d (≤ 2 decimals)", (q, f, expected) => {
    expect(scaleQuantity(q, f)).toBe(expected);
  });
  it.each([
    [2, "2"],
    [0.5, "½"],
    [1.5, "1½"],
    [0.25, "¼"],
    [0.75, "¾"],
    [1.33, "1⅓"],
    [0.67, "⅔"],
    [0.4, "0.4"],
    [2.13, "2.13"],
  ])("formatQuantity(%d) = %s", (q, s) => {
    expect(formatQuantity(q)).toBe(s);
  });
  it("normalizes string and object items, skipping junk", () => {
    expect(normalizeChecklist(["a", "", 3], {})).toEqual([{ label: "a", checked: false, index: 0 }]);
    expect(
      normalizeChecklist([{ item: "eggs", quantity: 2, unit: "pc", done: true }, { quantity: 1 }], {
        label_key: "item",
        checked_key: "done",
        quantity_key: "quantity",
        unit_key: "unit",
      }),
    ).toEqual([{ index: 0, label: "eggs", checked: true, quantity: 2, unit: "pc", note: undefined }]);
  });
  it("toggleChecked returns the whole array with one item flipped (others untouched)", () => {
    const items = [{ idea: "a", purchased: false }, { idea: "b" }];
    expect(toggleChecked(items, 1, "purchased")).toEqual([
      { idea: "a", purchased: false },
      { idea: "b", purchased: true },
    ]);
    expect(items[1]).toEqual({ idea: "b" });
    expect(toggleChecked("x", 0, "p")).toBeUndefined();
    expect(toggleChecked(["s"], 0, "p")).toBeUndefined();
  });
});

describe("dates", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  it("parses calendar dates, month-days and instants; rejects junk", () => {
    expect(parseDateValue("2026-02-03")?.kind).toBe("date");
    expect(parseDateValue("--09-30")).toEqual({ kind: "month_day", month: 9, day: 30 });
    expect(parseDateValue("2026-12-06T10:00:00Z")?.kind).toBe("instant");
    expect(parseDateValue("tomorrow")).toBeUndefined();
    expect(parseDateValue("--13-01")).toBeUndefined();
    expect(parseDateValue(42)).toBeUndefined();
  });
  it.each([
    ["2026-12-06", "today"],
    ["2026-12-05", "yesterday"],
    ["2026-12-03", "3 days ago"],
    ["2026-11-20", "2 weeks ago"],
    ["2026-06-01", "6 months ago"],
    ["2024-12-01", "2 years ago"],
    ["2026-12-09", "in 3 days"],
  ])("relative %s → %s", (v, text) => {
    expect(formatDateValue(v, "relative", now)?.text).toBe(text);
  });
  it("relative instants use minutes/hours", () => {
    expect(formatDateValue(new Date("2026-12-06T11:55:00Z"), "relative", now)?.text).toBe("5 minutes ago");
    expect(formatDateValue("2026-12-06T09:00:00Z", "relative", now)?.text).toBe("3 hours ago");
  });
});

describe("safeHref", () => {
  it("accepts http, https, mailto", () => {
    expect(safeHref("https://a.example/x?y=1")).toBe("https://a.example/x?y=1");
    expect(safeHref("http://a.example")).toBe("http://a.example/");
    expect(safeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
  });
  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "ftp://x",
    "//x.y",
    "x.y",
    "",
    "java\nscript:1",
    "https://",
  ])("rejects %j", (v) => {
    expect(safeHref(v)).toBeUndefined();
  });
  it("rejects non-strings", () => {
    expect(safeHref(undefined)).toBeUndefined();
    expect(safeHref({ href: "https://x.y" })).toBeUndefined();
  });
});

describe("schema-form helpers", () => {
  it("fieldKind: a whole-number rating from 1 is picked as stars; other numbers stay inputs", () => {
    expect(fieldKind("rating", { type: "integer", minimum: 1, maximum: 5 })).toEqual({
      kind: "rating",
      max: 5,
    });
    expect(fieldKind("rating", { type: "number", minimum: 1, maximum: 5 })).toEqual({
      kind: "number",
      integer: false,
    });
    expect(fieldKind("servings", { type: "integer", minimum: 1, maximum: 5 })).toEqual({
      kind: "number",
      integer: true,
    });
  });

  it("fieldKind maps JSON Schema nodes to widgets", () => {
    expect(fieldKind("name", { type: "string", maxLength: 200 })).toEqual({
      kind: "string",
      multiline: false,
      inputType: "text",
    });
    expect(fieldKind("notes", { type: "string", maxLength: 100 })).toMatchObject({
      kind: "string",
      multiline: true,
    });
    expect(fieldKind("x", { type: "string", maxLength: 20000 })).toMatchObject({ multiline: true });
    expect(fieldKind("d", { type: "string", format: "date" })).toMatchObject({ inputType: "date" });
    expect(fieldKind("t", { type: "string", enum: ["a", "b"] })).toEqual({
      kind: "enum",
      options: ["a", "b"],
    });
    expect(fieldKind("n", { type: "integer" })).toEqual({ kind: "number", integer: true });
    expect(fieldKind("b", { type: "boolean" })).toEqual({ kind: "boolean" });
    expect(fieldKind("tags", { type: "array", items: { type: "string", maxLength: 50 } })).toEqual({
      kind: "tags",
    });
    expect(fieldKind("steps", { type: "array", items: { type: "string", maxLength: 2000 } })).toEqual({
      kind: "string_list",
    });
    expect(fieldKind("rows", { type: "array", items: { type: "object", properties: {} } }).kind).toBe(
      "object_list",
    );
    expect(fieldKind("o", { type: "object", properties: { a: { type: "number" } } }).kind).toBe("object");
    expect(fieldKind("u", { anyOf: [{ type: "null" }, { type: "number" }] })).toEqual({
      kind: "number",
      integer: false,
    });
  });
  it("cleanRecord drops empty strings, NaN, empty objects and empty rows", () => {
    expect(
      cleanRecord({
        a: "",
        b: " x ",
        c: Number.NaN,
        d: {},
        e: { f: "" },
        g: [{ item: "" }, { item: "eggs" }],
        h: false,
        i: [],
      }),
    ).toEqual({ b: " x ", g: [{ item: "eggs" }], h: false, i: [] });
  });
  it("topLevelMergePatch: changed keys, removed → null, unchanged omitted, arrays/objects whole", () => {
    expect(
      topLevelMergePatch(
        { name: "A", company: "X", tags: ["a"], macros: { calories: 1 }, same: [1] },
        { name: "B", tags: ["a", "b"], macros: { calories: 1 }, same: [1], added: 3 },
      ),
    ).toEqual({ name: "B", company: null, tags: ["a", "b"], added: 3 });
  });
  it("pointerLabel renders 1-based indexes and humanized keys", () => {
    expect(pointerLabel("/ingredients/2/quantity")).toBe("Ingredients › 3 › Quantity");
    expect(pointerLabel("/last_contact_date")).toBe("Last contact date");
    expect(pointerLabel("")).toBe("Record");
  });
});

describe("sortRecords", () => {
  const r = (id: string, data: Record<string, unknown>, updatedAt?: string) => ({
    id,
    packType: "t",
    data,
    updatedAt,
  });
  it("sorts by field asc/desc with missing values last in both directions", () => {
    const list = [r("a", { n: 2 }), r("b", {}), r("c", { n: 10 })];
    expect(sortRecords(list, { field: "data.n", dir: "asc" }).map((x) => x.id)).toEqual(["a", "c", "b"]);
    expect(sortRecords(list, { field: "data.n", dir: "desc" }).map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
  it("defaults to updated_at desc", () => {
    const list = [r("a", {}, "2026-01-01T00:00:00Z"), r("b", {}, "2026-03-01T00:00:00Z")];
    expect(sortRecords(list, undefined).map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("userFacingDescription", () => {
  it("rewrites assistant-facing pack descriptions in the second person", () => {
    expect(
      userFacingDescription(
        "People the user knows: who they are, what matters to them, and every touchpoint.",
      ),
    ).toBe("People you know: who they are, what matters to them, and every touchpoint.");
    expect(userFacingDescription("The user's cookbook: structured, scalable recipes.")).toBe(
      "Your cookbook: structured, scalable recipes.",
    );
    expect(userFacingDescription("Things the user has read and the user is reading.")).toBe(
      "Things you have read and you are reading.",
    );
    expect(userFacingDescription("Notes for the user.")).toBe("Notes for you.");
  });
});

describe("packLead (the line under a pack's page title)", () => {
  it("uses the pack's own words for people, never the assistant-facing description", () => {
    expect(packLead(recipesPack)).toBe("Dishes you cook or want to try, with your own tweaks and ratings.");
    expect(packLead(relationshipsPack)).toBe(
      "Remember what matters to the people you care about, and keep the small promises you make them.",
    );
    for (const pack of [recipesPack, relationshipsPack]) {
      expect(packLead(pack)).not.toBe(userFacingDescription(pack.description));
    }
  });
  it("falls back to the reworded description for a pack without a lead", () => {
    expect(packLead({ description: "Books the user has read." })).toBe("Books you have read.");
  });
});

describe("capitalizeFirst", () => {
  it("matches what badges show: first letter only, the rest untouched", () => {
    expect(capitalizeFirst("thai")).toBe("Thai");
    expect(capitalizeFirst("middle eastern")).toBe("Middle eastern");
    expect(capitalizeFirst("")).toBe("");
  });
});

describe("subtitleParts / subtitleText", () => {
  const spec = { fields: ["data.author", "data.site"], separator: " · " };
  it("keeps the present, trimmed parts in order and joins them", () => {
    expect(subtitleParts({ author: " Ada ", site: "x.com" }, spec)).toEqual(["Ada", "x.com"]);
    expect(subtitleParts({ site: "x.com" }, spec)).toEqual(["x.com"]);
    expect(subtitleText({ author: "Ada", site: "x.com" }, spec)).toBe("Ada · x.com");
    expect(subtitleText({}, spec)).toBeUndefined();
    expect(subtitleText({ role: "VP" }, "data.role")).toBe("VP");
    expect(subtitleParts({}, undefined)).toEqual([]);
  });
});
