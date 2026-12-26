import { type FieldDef, TYPE_PROPERTY, type VaultType } from "@core/vault";

/** What Obsidian's own cell would show badly, worked out for the table instead. */
function formula({ key, type, yearly }: FieldDef): string | null {
  if (type === "image") return `if(note.${key}, image(note.${key}))`;
  // A day without its year is written --04-12. 2000 was a leap year, so 29 February is a day too.
  if (type === "date" && yearly)
    return `if(note.${key}, if(note.${key}.toString().startsWith("--"), date(note.${key}.toString().replace("--", "2000-")).format("D MMM"), date(note.${key}).format("D MMM YYYY")))`;
  return null;
}

function heading(field: FieldDef): string {
  const unit = field.type === "minutes" ? "min" : field.unit;
  return unit ? `${field.label} (${unit})` : field.label;
}

/** Addresses and lists take the room that is left, so they come last. */
const rank = ({ type }: FieldDef) => (type === "list" ? 2 : type === "link" ? 1 : 0);

/** A base with the type's notes as Kibako cards and as Obsidian's own table. */
export function baseFileText(type: VaultType, cardsView: string): string {
  const image = type.fields.find((f) => f.type === "image");
  const facts = type.fields
    .filter((f) => f.type !== "image")
    .slice(0, 6)
    .sort((a, b) => rank(a) - rank(b));
  const columns = [...(image ? [image] : []), ...facts];
  // Obsidian's Search looks only in what a view lists. The cards don't draw this list, so it can be everything
  // that has words: not a picture's file, nor the "true" of a box.
  const searched = type.fields.filter((f) => f.type !== "image" && f.type !== "checkbox");
  const formulas = [...new Set([...columns, ...searched])].flatMap((f) => {
    const text = formula(f);
    return text ? [`  ${f.key}: ${JSON.stringify(text)}`] : [];
  });
  const id = (f: FieldDef) => `${formula(f) ? "formula" : "note"}.${f.key}`;
  // Headings in the type's words, not the properties'. JSON's quotes are YAML's too.
  const named = (key: string, name: string) => [`  ${key}:`, `    displayName: ${JSON.stringify(name)}`];
  return [
    "filters:",
    "  and:",
    `    - ${TYPE_PROPERTY} == "${type.id}"`,
    ...(formulas.length > 0 ? ["formulas:", ...formulas] : []),
    "properties:",
    ...named("file.name", "Name"),
    ...columns.flatMap((f) => named(id(f), heading(f))),
    "views:",
    `  - type: ${cardsView}`,
    // Obsidian's own is called Table already.
    `    name: ${type.view.collection.table ? "Overview" : "Cards"}`,
    "    order:",
    "      - file.name",
    "      - note.aliases",
    ...searched.map((f) => `      - ${id(f)}`),
    "  - type: table",
    "    name: Table",
    "    order:",
    ...(image ? [`      - ${id(image)}`] : []),
    "      - file.name",
    ...facts.map((f) => `      - ${id(f)}`),
    ...(image ? ["    columnSize:", `      ${id(image)}: 64`] : []),
    "",
  ].join("\n");
}
