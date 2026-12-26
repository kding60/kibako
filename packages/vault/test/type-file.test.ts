import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTypeFile } from "../src/index.ts";
import { firstBrowse } from "../src/view/index.ts";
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
    expect(JSON.stringify({ ...view.detail, edits: [] })).not.toContain("data.cuisine");
  });

  it("person puts open promises first, then the favorites, then everyone A to Z", () => {
    const { view } = typeOf("person");
    expect(view.collection.sections?.groups[0]?.title).toBe("Things I said I'd do");
    expect(view.collection.sections?.first).toEqual({ field: "data.favorite", title: "Favorites" });
    expect(view.collection.sections?.rest).toEqual({ title: "Everyone", letters: true });
  });

  it("person puts what is late, due this week or a near birthday on Home, and leaves undated promises off", () => {
    const rules = typeOf("person").view.collection.highlights?.rules ?? [];
    expect(rules.map((r) => ("due" in r ? r.due : r.when))).toEqual(["overdue", "upcoming", "upcoming"]);
    expect(rules[1]).toMatchObject({ within_days: 7 });
    expect(typeOf("article").view.collection.highlights).toBeUndefined();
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

it("a type can say what Kibako AI offers beside a note and beside the collection", () => {
  const { ask } = typeOf(
    "idea",
    typeFile(
      "name: Ideas\nfolder: ideas\npage:\n  ask: [Explain this, { label: Log it, say: 'Today:', finish: true }]",
    ),
  );
  expect(ask).toEqual({
    note: [
      { label: "Explain this", say: "Explain this" },
      { label: "Log it", say: "Today:", finish: true },
    ],
    collection: [],
  });
  expect(typeOf("problem").ask.note.map((s) => s.label)).toContain("Quiz me");
  expect(problems("name: Ideas\nfolder: ideas\ncollection:\n  ask: [{ label: Go }]")).toHaveLength(1);
});

it("an index can lead with the notes ticked in a checkbox", () => {
  const people = (more: string) =>
    `name: People\nfolder: people\nfields:\n  near: { type: checkbox, label: Near }\n  role: text\n${more}`;
  // Nothing in this type asks for attention, and the ticked ones still stand above the rest.
  const { sections } = typeOf("person", typeFile(people("collection: { style: index, first: near }"))).view
    .collection;
  expect(sections).toMatchObject({ first: { field: "data.near", title: "Near" }, rest: { letters: true } });
  expect(problems(people("collection: { style: index, first: near }"))).toEqual([]);
  expect(problems(people("collection: { style: index, first: role }"))).toHaveLength(1);
  expect(problems(people("collection: { style: index, first: nobody }"))).toHaveLength(1);
  expect(problems(people("collection: { first: near }"))[0]).toContain("first is for style: index");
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

it("a type may have had a checkbox for archived notes before every type did", () => {
  const type = typeOf(
    "thing",
    typeFile(
      "name: T\nfolder: t\nfields:\n  archived: checkbox\n  star: checkbox\ncollection:\n  filter: [archived, star]",
    ),
  );
  expect(type.view.collection.browse?.filters.map((f) => f.field)).toEqual(["data.star"]);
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
      "what every note has",
      "name: T\nfolder: t\nfields:\n  archived: date",
      '7: fields.archived: "archived" is reserved',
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
  it.each(["article", "shelf", "idea", "stock", "memory", "problem", "pattern", "topic"])(
    "%s is a usable type",
    (id) => {
      expect(typeOf(id).view.collection.cards?.body?.some((e) => e.type === "excerpt")).toBe(true);
    },
  );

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
  });

  it("a log that is counted is on the card, orders the collection when it has entries, and has its buttons", () => {
    const { collection, detail } = typeOf("recipe").view;
    expect(collection.cards.body[0]).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ label: "Cooked", renderer: "times" })]),
    });
    // The order a person gave the collection's own view stays until they choose this one.
    expect(collection.browse).toEqual({
      filters: [],
      as_given: true,
      sorts: [{ field: "data.cooked", label: "Cooked longest ago", by: "last" }],
    });
    expect(detail.strip).toContainEqual({
      type: "days",
      plan: { field: "data.planned", label: "Planned", what: "Cook it" },
      log: { field: "data.cooked", label: "Cooked" },
    });
  });

  it("puts the options of one choice above, once, and stands covers upright when asked", () => {
    const { type } = parseTypeFile(
      "thing",
      typeFile(`name: T
folder: t
fields:
  kind: { type: choice, options: [b, a] }
  star: checkbox
  front: image
card: { cover: { image: front, icon: books, tall: true } }
collection: { tabs: kind, filter: [star, kind] }
`),
    );
    expect(type?.view.collection.browse?.filters).toEqual([
      { field: "data.kind", label: "Kind", order: ["b", "a"], tabs: true },
      { field: "data.star", label: "Star", ticked: true },
    ]);
    expect(type?.view.collection.cards.cover).toMatchObject({ icon: "books", tall: true });
  });

  it.each([
    ["fields:\n  a: { type: number, practice: true }", "practice is for ratings"],
    ["sections:\n  A: { type: list, count: true }", "count is for logs"],
    ["sections:\n  A: { type: tasks, plan: Do it }", "plan is for tasks with remind: true"],
    ["sections:\n  A: { type: tasks, remind: true, plan: '**Do** it' }", "plan is plain words"],
    [
      "sections:\n  A: { type: log, count: true }\n  B: { type: log, count: true }",
      "Only one section can have count",
    ],
    ["fields:\n  a: text\ncollection: { tabs: a }", '"a" is a text field; this needs choice'],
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

describe("a type for comparing figures", () => {
  const FIELDS = `name: Funds
folder: funds
fields:
  gain: { type: number, unit: "%", high_first: true, note: "{usual}% in most years" }
  usual: number
  cost: { type: number, range: { from: low, to: high, mark: usual } }
  low: number
  high: number
  kind: text
  tags: list
`;
  const COLLECTION = "collection: { style: table, columns: [gain, cost, tags], sort: [kind] }";
  const { view } = typeOf("fund", typeFile(FIELDS + COLLECTION));

  it("has a column for each, with what makes sense of it", () => {
    expect(view.collection.table?.columns).toMatchObject([
      { field: "data.gain", note: [{ field: "data.usual" }, "% in most years"] },
      { field: "data.cost", range: { from: "data.low", to: "data.high", mark: "data.usual" } },
      { field: "data.tags" },
    ]);
  });

  it("is ordered by its columns too, except lists", () => {
    expect(view.collection.browse?.sorts.map((s) => [s.field, s.high_first])).toEqual([
      ["data.kind", undefined],
      ["data.gain", true],
      ["data.cost", undefined],
    ]);
  });

  it("opens by name when nothing is said, and has no order by plain text", () => {
    const { browse } = typeOf(
      "fund",
      typeFile(`${FIELDS}collection: { style: table, columns: [kind, gain] }`),
    ).view.collection;
    expect(browse && firstBrowse(browse).sort).toBe("");
    expect(browse?.sorts.map((s) => s.field)).toEqual(["data.gain"]);
  });

  it("draws the bookmark with the icon of its field", () => {
    const text = typeFile(
      `name: Funds\nfolder: funds\nfields: { liked: { type: checkbox, icon: star }, gain: number }\ncard: { bookmark: liked }\ncollection: { style: table, columns: [gain] }`,
    );
    expect(typeOf("fund", text).view.collection.cards.header.right).toMatchObject([{ icon: "star" }]);
  });

  it("a field said under a figure is not said again on the page, and one that is only drawn is", () => {
    const page = typeOf("fund", typeFile(`${FIELDS}page: { stats: [gain, cost] }\n${COLLECTION}`)).view
      .detail;
    const said = JSON.stringify([page.main, page.sidebar]);
    expect(said).not.toContain("data.usual");
    expect(said).toContain("data.low");
  });

  it.each([
    ["collection: { style: table }", "A table needs columns, e.g. [cook_time, cuisine]"],
    ["collection: { columns: [gain] }", "columns is for style: table"],
    ["collection: { style: table, columns: [size] }", '"size" is not one of this type\'s fields'],
  ])("%s", (collection, message) => {
    expect(problems(FIELDS + collection).join()).toContain(message);
  });

  it.each([
    ["{ type: text, note: hello }", "note is for numbers"],
    ['{ type: number, note: "{size}" }', '"size" is not one of this type\'s fields'],
    ["{ type: number, range: { from: low } }", "A range needs both from and to, or neither"],
    ["{ type: number, range: {} }", "A range needs from and to, or a mark"],
    ["{ type: number, range: { mark: kind } }", '"kind" is a text field; this needs number'],
    ["{ type: rating, practice: true }", "A table has no place for a pin or practice field"],
  ])("extra: %s", (field, message) => {
    const yaml = FIELDS.replace("  kind: text", `  extra: ${field}\n  kind: text`) + COLLECTION;
    expect(problems(yaml).join()).toContain(message);
  });
});
