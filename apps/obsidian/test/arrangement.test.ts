import { expect, it } from "vitest";
import {
  type Arrangement,
  arranged,
  inOrder,
  isPinned,
  landing,
  moved,
  pinsMoved,
  pinsOf,
  pinToggled,
  placed,
  toggled,
  UNARRANGED,
} from "../src/arrangement.ts";

const letters = (chosen: string[], usual = ["a", "b", "c", "d"]) => inOrder(usual, (k) => k, chosen).join("");

it("shows the person's order, and what they never placed where it would stand without one", () => {
  expect(letters([])).toBe("abcd");
  expect(letters(["d", "a", "b", "c"])).toBe("dabc");
  // "b" is new: after "a", wherever that went. "gone" is not there now.
  expect(letters(["c", "a", "gone", "d"])).toBe("cabd");
  // The first of all, when it is new, comes first.
  expect(letters(["d", "c", "b"])).toBe("adcb");
});

it("keeps the place of what is not there just now", () => {
  const first = placed(UNARRANGED, "category:Life", ["type:shelf", "type:idea", "type:recipe"]);
  // The idea type has a mistake in its file, and the recipes are moved up meanwhile.
  const next = placed(first, "category:Life", ["type:recipe", "type:shelf"]);
  expect(next.items["category:Life"]).toEqual(["type:recipe", "type:shelf", "type:idea"]);
  expect(placed(next, null, ["other", "category:Life"])).toEqual({
    ...next,
    sections: ["other", "category:Life"],
  });
  expect(UNARRANGED.items).toEqual({});
});

it("closes a section and opens it again", () => {
  const closed = toggled(UNARRANGED, "other");
  expect(closed.closed).toEqual(["other"]);
  expect(toggled(closed, "other").closed).toEqual([]);
});

it("puts the categories and their collections in that order on the pages too", () => {
  const of = (id: string) => ({ type: { id } });
  const listing = {
    alone: [of("memory")],
    categories: [
      { name: "Life", collections: [of("idea"), of("recipe")], notes: [] },
      { name: "Study", collections: [of("topic")], notes: [] },
    ],
    others: [],
  };
  const now: Arrangement = {
    closed: ["category:Life"],
    sections: ["category:study", "category:life"],
    items: { "category:life": ["type:recipe", "type:idea"] },
  };
  const { categories, alone } = arranged(listing, now);
  expect(alone).toEqual(listing.alone);
  expect(categories.map((c) => [c.name, ...c.collections.map((t) => t.type.id)])).toEqual([
    ["Study", "topic"],
    ["Life", "recipe", "idea"],
  ]);
});

it("lands past what its edge has crossed the middle of, also when they differ in height", () => {
  const boxes = [
    { top: 0, height: 30 },
    { top: 30, height: 100 },
    { top: 130, height: 30 },
  ];
  expect(landing(boxes, 0, 49)).toBe(0);
  expect(landing(boxes, 0, 51)).toBe(1);
  expect(landing(boxes, 0, 130)).toBe(2);
  expect(landing(boxes, 2, -40)).toBe(2);
  expect(landing(boxes, 2, -51)).toBe(1);
  expect(landing(boxes, 2, -130)).toBe(0);
  expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
});

it("pins a note below the others, shows the list again, and takes a pin out", () => {
  const closed = toggled(pinToggled(UNARRANGED, "a/One.md"), "pinned");
  const both = pinToggled(closed, "Two.md");
  expect(pinsOf(both)).toEqual(["a/One.md", "Two.md"]);
  expect(both.closed).toEqual([]);
  // Taking one out does not open a list the person closed.
  const one = pinToggled(toggled(both, "pinned"), "a/One.md");
  expect([pinsOf(one), one.closed, isPinned(one, "a/One.md")]).toEqual([["Two.md"], ["pinned"], false]);
});

it("keeps a pin in its place when the note gets another name", () => {
  const now = ["a/One.md", "Two.md"].reduce(pinToggled, UNARRANGED);
  expect(pinsOf(pinsMoved(now, "a/One.md", "b/Uno.md"))).toEqual(["b/Uno.md", "Two.md"]);
  expect(pinsMoved(now, "Three.md", "Four.md")).toBe(now);
  // Onto the path of a pin whose note is gone.
  expect(pinsOf(pinsMoved(now, "a/One.md", "Two.md"))).toEqual(["Two.md"]);
});
