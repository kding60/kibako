import { describe, expect, it } from "vitest";
import {
  factValue,
  initialOf,
  initialsOf,
  subtitleParts,
  subtitleText,
  TINT_COUNT,
  tintIndex,
} from "../src/utils/card.ts";
import { formatQuantity, normalizeChecklist, scaleQuantity, toggleChecked } from "../src/utils/checklist.ts";
import { formatDateValue, parseDateValue } from "../src/utils/dates.ts";
import { formatDuration, unitText } from "../src/utils/format.ts";
import { safeHref } from "../src/utils/links.ts";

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
    expect(normalizeChecklist(["a", "", 3], { label_key: "item" })).toEqual([
      { label: "a", checked: false, index: 0 },
    ]);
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
    for (const no of ["--13-01", "--02-31", "2026-02-31", "2026-13-45", "2025-02-29"])
      expect([no, parseDateValue(no)]).toEqual([no, undefined]);
    expect(parseDateValue("--02-29")?.kind).toBe("month_day");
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
    // Late in the evening, yesterday morning is yesterday, wherever the viewer is.
    const evening = new Date(2026, 11, 6, 23, 0);
    expect(formatDateValue(new Date(2026, 11, 5, 9, 0), "relative", evening)?.text).toBe("yesterday");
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

describe("card helpers", () => {
  it("tintIndex is stable, case/space-insensitive and in range", () => {
    expect(tintIndex("Thai")).toBe(tintIndex(" thai "));
    for (const v of ["thai", "italian", "", "日本"]) {
      expect(tintIndex(v)).toBeGreaterThanOrEqual(0);
      expect(tintIndex(v)).toBeLessThan(TINT_COUNT);
    }
  });

  it("initials", () => {
    expect(initialsOf("Sarah Jenkins")).toBe("SJ");
    expect(initialsOf("Elena María García")).toBe("EG");
    expect(initialsOf("Mum")).toBe("M");
    expect(initialsOf("  ")).toBe("");
    expect(initialOf("“Weeknight” Pad Thai")).toBe("W");
    expect(initialOf("élan")).toBe("É");
    expect(initialOf("ivan")).toBe("I"); // fixed locale (a Turkish browser would give "İ")
  });

  it("formatDuration: minutes → min / h / h min", () => {
    expect([0, 25, 59.6, 60, 90, 240, -5].map(formatDuration)).toEqual([
      "0 min",
      "25 min",
      "1 h",
      "1 h",
      "1 h 30 min",
      "4 h",
      "0 min",
    ]);
  });

  it("joined subtitles skip missing parts; summed facts add the numbers present", () => {
    const spec = { fields: ["data.role", "data.company"], separator: " at " };
    expect(subtitleText({ role: "CTO", company: "Northwind" }, spec)).toBe("CTO at Northwind");
    expect(subtitleText({ company: "Northwind" }, spec)).toBe("Northwind");
    expect(subtitleText({}, spec)).toBeUndefined();
    expect(subtitleText({ cuisine: "thai" }, "data.cuisine")).toBe("thai");
    expect(factValue({ a: 15, b: 10 }, ["data.a", "data.b"])).toBe(25);
    expect(factValue({ a: 15 }, ["data.a", "data.b"])).toBe(15);
    expect(factValue({}, ["data.a", "data.b"])).toBeUndefined();
  });
});

it("puts no space before a percentage or a multiple", () => {
  expect([unitText("kcal"), unitText("% a year"), unitText("× its pace")]).toEqual([
    "\u00a0kcal",
    "% a year",
    "× its pace",
  ]);
});
