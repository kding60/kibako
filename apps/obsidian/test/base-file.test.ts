import { parseTypeFile } from "@core/vault";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { baseFileText } from "../src/base-file.ts";

function base(fields: string) {
  const { type } = parseTypeFile("tea", `\`\`\`yaml\nname: Teas\nfolder: teas\nfields:\n${fields}\n\`\`\`\n`);
  if (!type) throw new Error("the type should be usable");
  return parse(baseFileText(type, "kibako-cards"));
}

it("writes a base that lists the type's notes as cards and as a table", () => {
  const made = base("  origin: text");
  expect(made).toMatchObject({
    filters: { and: ['kibako == "tea"'] },
    views: [
      { type: "kibako-cards", order: ["file.name", "note.aliases", "note.origin"] },
      { type: "table", order: ["file.name", "note.origin"] },
    ],
  });
  expect(made.formulas).toBeUndefined();
});

it("heads the table's columns with the type's words", () => {
  expect(
    base('  steep: { type: minutes, label: "Steep: first" }\n  heat: { type: number, unit: °C }').properties,
  ).toEqual({
    "file.name": { displayName: "Name" },
    "note.steep": { displayName: "Steep: first (min)" },
    "note.heat": { displayName: "Heat (°C)" },
  });
});

it("puts the picture first, and links and lists last", () => {
  const made = base("  tags: list\n  shop: link\n  origin: text\n  tin: image");
  expect(made.views[1].order).toEqual(["formula.tin", "file.name", "note.origin", "note.shop", "note.tags"]);
  expect(made.formulas).toEqual({ tin: "if(note.tin, image(note.tin))" });
});

it("spells out a yearly day, which may have no year", () => {
  const made = base("  picked: { type: date, yearly: true }\n  bought: date");
  expect(made.views[1].order).toEqual(["file.name", "formula.picked", "note.bought"]);
});

it("lets the search above the cards look in every property that has words", () => {
  const fields = ["a", "b", "c", "d", "e", "f"].map((key) => `  ${key}: text\n`).join("");
  const made = base(
    `${fields}  tin: image\n  liked: checkbox\n  tags: list\n  picked: { type: date, yearly: true }`,
  );
  expect(made.views[0].order).toEqual([
    "file.name",
    "note.aliases",
    ...["a", "b", "c", "d", "e", "f", "tags"].map((key) => `note.${key}`),
    "formula.picked",
  ]);
  // Every formula that is named is there.
  expect(Object.keys(made.formulas)).toEqual(["tin", "picked"]);
});
