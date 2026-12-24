import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTypeFile } from "../src/index.ts";
import { typeFile, typeOf } from "./helpers.ts";

const STARTERS = readdirSync(new URL("../types", import.meta.url)).map((f) => f.replace(".md", ""));

const problems = (yaml: string) =>
  parseTypeFile("thing", typeFile(yaml)).problems.map((p) => `${p.line}: ${p.message}`);

describe("starter types", () => {
  it("recipe has cooking mode and scalable ingredients leading the page", () => {
    const { view, folder, noun } = typeOf("recipe");
    expect({ folder, noun }).toEqual({ folder: "cooking", noun: "recipe" });
    expect(view.detail.follow_along).toEqual({ label: "Cooking mode" });
    expect(view.detail.sidebar_position).toBe("start");
    expect(view.detail.sidebar?.[0]).toMatchObject({
      type: "checklist",
      scalable: true,
      servings_field: "data.servings",
    });
    expect(view.collection.cards?.cover?.photo_field).toBe("data.photo");
    // The cuisine is written on the cover, so the page doesn't say it again.
    expect(JSON.stringify(view.detail)).not.toContain("data.cuisine");
  });

  it("person puts open promises first, then everyone A to Z", () => {
    const { view } = typeOf("person");
    expect(view.collection.sections?.groups[0]?.title).toBe("Things I said I'd do");
    expect(view.collection.sections?.rest).toEqual({ title: "Everyone", letters: true });
  });

  it("person puts what is late, due this week or a near birthday on Home, and leaves undated promises off", () => {
    const rules = typeOf("person").view.collection.highlights?.rules ?? [];
    expect(rules.map((r) => ("due" in r ? r.due : r.when))).toEqual(["overdue", "upcoming", "upcoming"]);
    expect(rules[1]).toMatchObject({ within_days: 7 });
    expect(typeOf("recipe").view.collection.highlights).toBeUndefined();
  });

  it("says what its notes are in one sentence", () => {
    expect(typeOf("recipe").about).toBe("Dishes you cook or want to try.");
    expect(typeOf("idea", "# Ideas\n\n```yaml\nname: Ideas\nfolder: ideas\n```\n").about).toBe("");
  });
});

it("a type can name the category it is listed under", () => {
  expect(typeOf("idea", typeFile("name: Ideas\nfolder: ideas\ncategory: ' Study '")).category).toBe("Study");
  expect(typeOf("recipe").category).toBeNull();
  expect(problems("name: Ideas\nfolder: ideas\ncategory: ''")).toHaveLength(1);
});

describe("every starter type", () => {
  it.each(STARTERS)("%s draws only what its notes hold", (id) => {
    const type = typeOf(id);
    const held = new Set(["title", ...type.fields.map((f) => f.key), ...type.sections.map((s) => s.key)]);
    const drawn = [...JSON.stringify(type.view).matchAll(/"data\.([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((key) => !held.has(key))).toEqual([]);
  });
});

describe("a minimal type", () => {
  it("gets a sensible card and page, and every field and section is placed", () => {
    const { view } = typeOf(
      "fragrance",
      typeFile(`
name: Fragrances
folder: general/fragrances
fields:
  house: text
  season: { type: choice, options: [summer, winter] }
  notes_list: list
  rating: rating
sections:
  Thoughts: text
`),
    );
    expect(view.collection.cards?.body[0]).toMatchObject({ type: "facts" });
    const page = JSON.stringify(view.detail);
    for (const key of ["house", "season", "notes_list", "rating", "thoughts"])
      expect(page).toContain(`data.${key}`);
  });

  it("works with nothing but a name and a folder", () => {
    expect(typeOf("idea", typeFile("name: Ideas\nfolder: ideas")).view.detail.main).toEqual([]);
  });

  it("refuses the old `advanced` setting by name", () => {
    expect(problems("name: T\nfolder: t\nadvanced:\n  detail: {}")).toEqual([
      '6: type: unknown setting "advanced"',
    ]);
  });
});

describe("problems name the line and what to do", () => {
  it.each([
    [
      "no such field",
      "name: T\nfolder: t\nfields:\n  a: text\ncard:\n  show: [b]",
      '9: card.show: "b" is not one of this type\'s fields',
    ],
    ["unknown setting", "name: T\nfolder: t\ncolour: red", '6: type: unknown setting "colour"'],
    ["unknown kind", "name: T\nfolder: t\nfields:\n  a: words", "7: fields.a: use one of text, number"],
    [
      "choice without options",
      "name: T\nfolder: t\nfields:\n  a: choice",
      "7: fields.a: A choice needs options",
    ],
    [
      "heading clash",
      "name: T\nfolder: t\nfields:\n  notes: text\nsections:\n  Notes: text",
      '9: sections.Notes: "Notes" clashes with the field "notes"',
    ],
    [
      "a name that means something to JavaScript",
      "name: T\nfolder: t\nfields:\n  constructor: text",
      '7: fields.constructor: "constructor" is reserved',
    ],
    [
      "icon with a capital",
      "name: T\nfolder: t\nfields:\n  a: { type: number, icon: Map Pin }",
      "Icon names are lowercase",
    ],
    ["yaml syntax", "name: T\nfolder: [t", "YAML:"],
  ])("%s", (_name, yaml, expected) => {
    expect(problems(yaml).join("\n")).toContain(expected);
  });

  it("a file without a yaml block, or with a name that cannot be a type", () => {
    expect(parseTypeFile("thing", "# Just prose").problems[0]?.message).toMatch(/needs a ```yaml block/);
    expect(parseTypeFile("My Type", typeFile("name: T")).problems[0]?.message).toContain('"my_type.md"');
  });
});

describe("the other starter types", () => {
  it.each(["article", "shelf", "memory", "problem", "pattern", "topic"])("%s is a usable type", (id) => {
    expect(typeOf(id).view.collection.cards?.body?.some((e) => e.type === "excerpt")).toBe(true);
  });

  it("memory leads with what every assistant is told", () => {
    const { view } = typeOf("memory");
    expect(view.collection.sections?.groups[0]?.title).toBe("Always know");
    expect(view.collection.sections?.rest).toEqual({ title: "When it comes up", layout: "cards" });
  });
});

describe("a type for practising", () => {
  const { view } = typeOf(
    "card",
    typeFile(`
name: Cards
folder: cards
fields:
  number: number
  level: { type: choice, options: [easy, hard] }
  star: checkbox
  known: { type: rating, practice: true }
sections:
  Front: text
  Slips: list
page: { side: [Slips, known], stats: [known], side_top: true }
card: { show: [known] }
collection: { filter: [level, star], sort: [number, level] }
`),
  );

  it("shows the rating once on the card and once on the page, as something to set", () => {
    const known = { type: "practice", field: "data.known", label: "Known", max: 5 };
    expect(view.collection.cards.body).toEqual([known]);
    expect(view.detail.strip).toEqual([known]);
    expect(JSON.stringify([view.detail.main, view.detail.sidebar])).not.toContain("data.known");
  });

  it("says how the collection is narrowed and ordered, and puts the side on top", () => {
    expect(view.collection.browse).toEqual({
      practice: { field: "data.known", label: "Known" },
      filters: [
        { field: "data.level", label: "Level", order: ["easy", "hard"] },
        { field: "data.star", label: "Star", ticked: true },
      ],
      sorts: [
        { field: "data.number", label: "Number", by: "number" },
        { field: "data.level", label: "Level", by: "value", order: ["easy", "hard"] },
      ],
    });
    expect(view.detail.sidebar_position).toBe("top");
    expect(typeOf("recipe").view.collection.browse).toBeUndefined();
  });

  it.each([
    ["fields:\n  a: { type: number, practice: true }", "practice is for ratings"],
    [
      "fields:\n  a: { type: rating, practice: true }\n  b: { type: rating, practice: true }",
      "Only one rating can have practice",
    ],
    ["fields:\n  a: rating\ncollection: { filter: [a] }", '"a" is a rating field'],
    ["fields:\n  a: list\ncollection: { sort: [a] }", '"a" is a list field'],
    ["page: { side_first: true, side_top: true }", "Choose one of side_first and side_top"],
  ])("%s", (yaml, expected) => {
    expect(problems(`name: T\nfolder: t\n${yaml}`).join("\n")).toContain(expected);
  });
});
