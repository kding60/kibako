import { describe, expect, it } from "vitest";
import {
  arrange,
  type BrowseSpec,
  type BrowseState,
  choicesOf,
  countSeen,
  currentBrowse,
  emptyFields,
  firstBrowse,
  inView,
  narrow,
  pickOne,
  withoutEmpty,
} from "../src/view/index.ts";

const LEVEL = { field: "data.level", label: "Level", order: ["easy", "medium", "hard"] };
const spec: BrowseSpec = {
  practice: { field: "data.known", label: "Known" },
  filters: [LEVEL, { field: "data.lists", label: "Lists" }],
  sorts: [
    { field: "data.number", label: "Number", by: "number" },
    { ...LEVEL, by: "value" },
  ],
};
const record = (title: string, data: Record<string, unknown>) => ({ id: title, title, data });
const records = [
  record("Trie", { number: 208, level: "medium", lists: ["a", "b"], known: 4 }),
  record("Two Sum", { number: 1, level: "easy", lists: ["a"], known: 5 }),
  record("Atoi", { number: 8, level: "medium", lists: ["b"] }),
  record("Loose", {}),
];
const state = (change: Partial<BrowseState> = {}): BrowseState => ({ ...firstBrowse(spec), ...change });
const titles = (list: readonly { title?: string }[]) => list.map((r) => r.title);

describe("narrow", () => {
  it.each([
    [{}, ["Trie", "Two Sum", "Atoi", "Loose"]],
    [{ seen: "new" }, ["Atoi", "Loose"]],
    [{ seen: "seen", filters: { "data.level": "medium" } }, ["Trie"]],
    [{ filters: { "data.level": "medium", "data.lists": "b" } }, ["Trie", "Atoi"]],
  ] as const)("%j", (change, expected) => {
    expect(titles(narrow(records, spec, state(change)))).toEqual(expected);
  });
});

it("a value the type does not have stands after those it has", () => {
  const typo = [...records, record("Typo", { level: "esay" })];
  const headings = arrange(typo, spec, state({ sort: "data.level" })).map((g) => g.heading);
  expect(headings).toEqual(["easy", "medium", "esay", null]);
});

it("by a log the one last done longest ago comes first, and those never done keep to the end", () => {
  const cooked: BrowseSpec = {
    filters: [],
    as_given: true,
    sorts: [{ field: "data.cooked", label: "Cooked longest ago", by: "last" }],
  };
  const dishes = [
    record("Stew", { cooked: [{ date: "2026-12-20" }, { date: "2026-01-02" }] }),
    record("Soup", {}),
    record("Pie", { cooked: [{ date: "2026-03-01" }] }),
  ];
  const by = (sort: string) =>
    titles(arrange(dishes, cooked, { ...firstBrowse(cooked), sort }).flatMap((g) => g.records));
  expect(by(firstBrowse(cooked).sort)).toEqual(["Stew", "Soup", "Pie"]);
  expect(by("data.cooked")).toEqual(["Pie", "Stew", "Soup"]);
  // Until something was cooked there is nothing to order, and no menu for it.
  const empty = emptyFields({ browse: cooked }, dishes.slice(1, 2));
  expect(withoutEmpty({ browse: cooked }, empty).browse).toBeUndefined();
  expect(emptyFields({ browse: cooked }, dishes)).toEqual([]);
});

describe("counts say what one more press would leave", () => {
  it("in the type's own order, with every other choice kept", () => {
    expect(
      choicesOf(records, spec, state({ seen: "seen", filters: { "data.level": "easy" } }), LEVEL),
    ).toEqual([
      { value: "easy", count: 1 },
      { value: "medium", count: 1 },
    ]);
    expect(countSeen(records, spec, state({ filters: { "data.level": "medium" } }))).toEqual({
      new: 1,
      seen: 1,
    });
  });

  it("a checkbox asks for the ticked ones, also when there are none", () => {
    const ticked = { field: "data.star", label: "Star", ticked: true } as const;
    const starred = [record("A", { star: true }), record("B", { star: false }), record("C", {})];
    const by = { ...spec, filters: [ticked] };
    expect(choicesOf(starred, by, state(), ticked)).toEqual([{ value: "true", count: 1 }]);
    expect(choicesOf(starred.slice(1), by, state(), ticked)).toEqual([{ value: "true", count: 0 }]);
    expect(titles(narrow(starred, by, state({ filters: { "data.star": "true" } })))).toEqual(["A"]);
  });

  it("a chosen value no note has any more is still there to take back", () => {
    expect(choicesOf(records, spec, state({ filters: { "data.level": "hard" } }), LEVEL).at(-1)).toEqual({
      value: "hard",
      count: 0,
    });
  });
});

describe("arrange", () => {
  it("by number, by title, and by a value under its headings; what has none comes last", () => {
    const by = (sort: string) =>
      arrange(records, spec, state({ sort })).map((g) => [g.heading, ...titles(g.records)]);
    expect(by("data.number")).toEqual([[null, "Two Sum", "Atoi", "Trie", "Loose"]]);
    expect(by("")).toEqual([[null, "Atoi", "Loose", "Trie", "Two Sum"]]);
    expect(by("data.level")).toEqual([
      ["easy", "Two Sum"],
      ["medium", "Atoi", "Trie"],
      [null, "Loose"],
    ]);
  });
});

describe("arrange, the other way round", () => {
  const sorts = spec.sorts.map((s) => (s.field === "data.number" ? { ...s, high_first: true as const } : s));
  const by = (sort: string, reverse?: boolean) =>
    arrange(records, { ...spec, sorts }, state({ sort, reverse })).map((g) => [g.heading, titles(g.records)]);

  it("what has no value still comes last", () => {
    expect(by("data.level", true)).toEqual([
      ["medium", ["Atoi", "Trie"]],
      ["easy", ["Two Sum"]],
      [null, ["Loose"]],
    ]);
    expect(by("", true)).toEqual([[null, ["Two Sum", "Trie", "Loose", "Atoi"]]]);
  });

  it("the highest can come first, and turn round too", () => {
    expect(by("data.number")).toEqual([[null, ["Trie", "Atoi", "Two Sum", "Loose"]]]);
    expect(by("data.number", true)).toEqual([[null, ["Two Sum", "Atoi", "Trie", "Loose"]]]);
  });

  it("is kept with its order, and dropped with it", () => {
    expect(currentBrowse(spec, state({ sort: "data.number", reverse: true })).reverse).toBe(true);
    expect(currentBrowse(spec, state({ sort: "data.gone", reverse: true })).reverse).toBeUndefined();
  });
});

it("a choice the type file no longer offers is dropped", () => {
  const old: BrowseState = { seen: "new", filters: { "data.gone": "x" }, sort: "data.gone" };
  expect(currentBrowse({ filters: [], sorts: [] }, old)).toEqual({ seen: "all", filters: {}, sort: "" });
  expect(currentBrowse(spec, undefined).sort).toBe("data.number");
});

describe("pickOne", () => {
  it("can choose each of them, but not the last one again", () => {
    expect([0, 0.34, 0.99].map((n) => pickOne(records, "Trie", () => n)?.id)).toEqual([
      "Two Sum",
      "Atoi",
      "Loose",
    ]);
  });
  it("chooses the last one again only when it is alone", () => {
    expect(pickOne(records.slice(0, 1), "Trie")?.id).toBe("Trie");
    expect(pickOne([], null)).toBeNull();
  });
});

describe("notes that were put away", () => {
  const all = [
    { id: "a", data: {} },
    { id: "b", data: { archived: true } },
    { id: "c", data: { archived: false } },
  ];
  const ids = (show?: "with" | "only", from = all) => inView(from, show).map((r) => r.id);

  it("are left out until asked for, beside the others or alone", () => {
    expect([ids(), ids("with"), ids("only")]).toEqual([["a", "c"], ["a", "b", "c"], ["b"]]);
  });

  it("a choice made before says nothing once there are none", () => {
    expect(ids("only", all.slice(0, 1))).toEqual(["a"]);
  });
});
