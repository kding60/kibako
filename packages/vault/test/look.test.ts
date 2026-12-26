import { describe, expect, it } from "vitest";
import {
  type CollectionSpec,
  dressed,
  inLayout,
  type Look,
  layoutOf,
  layoutsOf,
  PLAIN_LOOK,
  readLook,
  savedLook,
  shownParts,
} from "../src/view/index.ts";

const photos: CollectionSpec = {
  cards: {
    cover: { field: "data.photo", label_field: "data.cuisine" },
    header: { title: "data.title", subtitle: "data.author" },
    body: [
      {
        type: "facts",
        items: [
          { field: "data.total_time", label: "Total time" },
          { field: "data.calories", label: "Calories" },
        ],
      },
      { type: "badge_list", field: "data.tags" },
    ],
  },
};
const table: CollectionSpec = {
  cards: { header: { title: "data.title" }, body: [] },
  table: {
    columns: [
      { field: "data.price", label: "Price" },
      { field: "data.pe", label: "P/E" },
    ],
  },
};
const list: CollectionSpec = {
  cards: { header: { title: "data.title", left: [{ type: "avatar", field: "data.title" }] }, body: [] },
  sections: {
    groups: [
      { title: "Pinned", rules: [{ when: "equals", field: "data.star", value: true, label: "Pinned" }] },
    ],
    rest: { title: "Everyone", letters: true },
  },
};
const look = (change: Partial<Look>): Look => ({ ...PLAIN_LOOK, ...change });

describe("saved and read", () => {
  it.each([
    PLAIN_LOOK,
    look({ layout: "table", compact: true, hidden: ["pe"] }),
    look({ size: "small", pictures: false }),
  ])("%j comes back as it was", (one) => {
    const saved = savedLook(one);
    expect(readLook((key) => saved[key])).toEqual(one);
  });

  it("a word it doesn't know, typed in the file, is as if nothing was", () => {
    const typed: Record<string, unknown> = {
      layout: "grid",
      cardSize: 3,
      rowSpacing: "tight",
      hidden: "tags",
    };
    expect(readLook((key) => typed[key])).toEqual(PLAIN_LOOK);
    expect(readLook(() => ["a", 1])).toEqual(look({ hidden: ["a"] }));
  });
});

describe("layouts", () => {
  it("each has its type's own, and only a type with columns can be a table", () => {
    expect([photos, table, list].map((c) => layoutOf(c, PLAIN_LOOK))).toEqual(["cards", "table", "list"]);
    expect(layoutsOf(photos)).toEqual(["cards", "list"]);
    expect(layoutOf(photos, look({ layout: "table" }))).toBe("cards");
  });

  it("going back to the type's own leaves nothing behind", () => {
    const away = inLayout(table, look({ compact: true }), "list");
    expect(away).toEqual(look({ layout: "list", compact: true }));
    expect(inLayout(table, away, "table")).toEqual(look({ compact: true }));
  });

  it("another layout draws none of the type's own", () => {
    expect(dressed(table, look({ layout: "cards" })).table).toBeUndefined();
    expect(dressed(list, look({ layout: "cards" })).sections).toBeUndefined();
    expect(dressed(photos, look({ layout: "list" })).sections).toEqual({
      groups: [],
      // Another layout is not another order.
      rest: { title: "All", as_given: true },
    });
  });
});

describe("what is shown", () => {
  it("nothing changed is the same object, so nothing is drawn again", () => {
    expect(dressed(photos, PLAIN_LOOK)).toBe(photos);
  });

  it("everything offered can be left out", () => {
    const hidden = shownParts(photos, "cards").map((p) => p.id);
    expect(shownParts(photos, "cards").map((p) => p.name)).toEqual([
      "Line under the name",
      "Total time",
      "Calories",
      "Tags",
    ]);
    const { header, body } = dressed(photos, look({ hidden })).cards;
    expect(header).toEqual({ title: "data.title" });
    expect(body).toEqual([]);
    const columns = shownParts(table, "table").map((p) => p.id);
    expect(dressed(table, look({ hidden: columns })).table?.columns).toEqual([]);
  });

  it("without pictures, what the cover said stands under the name", () => {
    const { cover, header } = dressed(photos, look({ pictures: false })).cards;
    expect(cover).toBeUndefined();
    expect(header.subtitle).toEqual({ fields: ["data.cuisine", "data.author"], separator: " · " });
    expect(dressed(list, look({ pictures: false })).cards.header.left).toBeUndefined();
    expect(dressed(photos, look({ pictures: false, layout: "list" })).cards.header.subtitle).toBe(
      "data.author",
    );
  });
});
