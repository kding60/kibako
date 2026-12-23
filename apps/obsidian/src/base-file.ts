import { TYPE_PROPERTY, type VaultType } from "@core/vault";

/** A base with the type's notes as Kibako cards and as Obsidian's own table. */
export function baseFileText(type: VaultType, cardsView: string): string {
  const columns = type.fields.filter((f) => f.type !== "image").slice(0, 6);
  return [
    "filters:",
    "  and:",
    `    - ${TYPE_PROPERTY} == "${type.id}"`,
    "views:",
    `  - type: ${cardsView}`,
    "    name: Cards",
    "  - type: table",
    "    name: Table",
    "    order:",
    "      - file.name",
    ...columns.map((f) => `      - ${f.key}`),
    "",
  ].join("\n");
}
