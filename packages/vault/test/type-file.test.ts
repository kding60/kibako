import { describe, expect, it } from "vitest";
import { parseTypeFile } from "../src/index.ts";
import { typeFile, typeOf } from "./helpers.ts";

const problems = (yaml: string) =>
  parseTypeFile("thing", typeFile(yaml)).problems.map((p) => `${p.line}: ${p.message}`);

describe("starter types", () => {
  it("recipe becomes a pack with cooking mode and scalable ingredients leading the page", () => {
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
  });

  it("person puts open promises first, then everyone A to Z", () => {
    const { view } = typeOf("person");
    expect(view.collection.sections?.groups[0]?.title).toBe("Things I said I'd do");
    expect(view.collection.sections?.rest).toEqual({ title: "Everyone", letters: true });
    // A memory aid, not a CRM: no rule anywhere talks about the last time you spoke.
    expect(JSON.stringify(view)).not.toMatch(/latest_date|older_than/);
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

  it("merges advanced settings over the generated view", () => {
    const { view } = typeOf(
      "thing",
      typeFile(
        "name: Things\nfolder: x\nfields:\n  a: text\nadvanced:\n  detail:\n    header: { subtitle: data.a }",
      ),
    );
    expect(view.detail.header.subtitle).toBe("data.a");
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
      "bad advanced ref",
      "name: T\nfolder: t\nadvanced:\n  detail:\n    header: { subtitle: data.zzz }",
      '"data.zzz" does not exist',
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

  it("memory leads with what every assistant is told, and people and memories stay private", () => {
    const { view } = typeOf("memory");
    expect(view.collection.sections?.groups[0]?.title).toBe("Always know");
    expect(view.collection.sections?.rest).toEqual({ title: "When it comes up", layout: "cards" });
    expect(["memory", "person", "recipe", "article"].map((id) => typeOf(id).private)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
