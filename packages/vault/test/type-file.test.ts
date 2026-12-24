import { describe, expect, it } from "vitest";
import { parseTypeFile } from "../src/index.ts";
import { typeFile, typeOf } from "./helpers.ts";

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

describe("every starter type", () => {
  it.each(["article", "memory", "person", "recipe", "shelf"])("%s draws only what its notes hold", (id) => {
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
  it.each(["article", "shelf", "memory"])("%s is a usable type", (id) => {
    expect(typeOf(id).view.collection.cards?.body?.some((e) => e.type === "excerpt")).toBe(true);
  });

  it("memory leads with what every assistant is told", () => {
    const { view } = typeOf("memory");
    expect(view.collection.sections?.groups[0]?.title).toBe("Always know");
    expect(view.collection.sections?.rest).toEqual({ title: "When it comes up", layout: "cards" });
  });
});
