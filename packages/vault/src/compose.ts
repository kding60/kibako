// A record written out as a note: the reverse of `parseNote`, for moving records into a vault.
import type { JsonObject } from "@core/domain";
import { stringify } from "yaml";
import type { CheckItem, LogItem, TaskItem } from "./items.ts";
import { TYPE_PROPERTY } from "./note.ts";
import type { SectionDef, VaultType } from "./type-file.ts";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** A "## " inside someone's text would start a new section of the note. */
const nested = (text: string) => text.trim().replace(/^##(?=\s)/gm, "###");

function yamlValue(value: unknown): string {
  if (typeof value === "string" && value.includes("\n")) return JSON.stringify(value);
  return stringify(value, { collectionStyle: "flow", flowCollectionPadding: false, lineWidth: 0 }).trim();
}

function sectionBody(section: SectionDef, value: unknown): string {
  if (section.type === "text") return nested(String(value));
  const items = value as unknown[];
  const line = (item: unknown): string => {
    switch (section.type) {
      case "checklist": {
        const { quantity, unit, item: name, note } = item as CheckItem;
        return `- ${oneLine([quantity, unit, name].filter((x) => x !== undefined).join(" "))}${note ? ` (${oneLine(note)})` : ""}`;
      }
      case "tasks": {
        const { what, done, due } = item as TaskItem;
        return `- [${done ? "x" : " "}] ${oneLine(what)}${due ? ` (due ${due})` : ""}`;
      }
      case "log": {
        const { date, what, how } = item as LogItem;
        return `- ${date}: ${oneLine(what)}${how ? ` (${how.replace("_", " ")})` : ""}`;
      }
      default:
        return `- ${oneLine(String(item))}`;
    }
  };
  return items
    .map((item, i) => (section.type === "steps" ? `${i + 1}. ${oneLine(String(item))}` : line(item)))
    .join("\n");
}

const blank = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** `data` in the type's own shape (as `parseNote` returns it); `extra` sections go last, as written. */
export function noteText(
  type: VaultType,
  data: JsonObject,
  options: { title?: string; extra?: readonly { heading: string; text: string }[] } = {},
): string {
  const lines = ["---", `${TYPE_PROPERTY}: ${type.id}`];
  if (options.title !== undefined) lines.push(`title: ${yamlValue(options.title)}`);
  for (const f of type.fields) {
    const value = data[f.key];
    if (!blank(value)) lines.push(`${f.key}: ${yamlValue(value)}`);
  }
  lines.push("---");
  for (const s of type.sections) {
    const value = data[s.key];
    if (!blank(value)) lines.push(`## ${s.heading}`, "", sectionBody(s, value), "");
  }
  for (const { heading, text } of options.extra ?? []) lines.push(`## ${heading}`, "", nested(text), "");
  return `${lines.join("\n").trimEnd()}\n`;
}
