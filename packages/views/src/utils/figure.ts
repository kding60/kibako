// What is said about one figure: its value, and the line under it. Pure.
import type { FieldDisplay, Figure } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { formatDateValue } from "./dates.ts";
import { formatDuration, formatNumber, humanize, scalarText, toFiniteNumber, unitText } from "./format.ts";

/** A field's value as words, without its unit. */
export function valueText(data: Record<string, unknown>, display: FieldDisplay): string | undefined {
  const value = getField(data, display.field);
  if (display.renderer === "date") return formatDateValue(value)?.text ?? scalarText(value);
  const n = display.renderer === undefined ? undefined : toFiniteNumber(value);
  if (n !== undefined)
    return display.renderer === "duration" ? formatDuration(n) : formatNumber(n, display.decimals);
  const text = scalarText(value);
  return text && humanize(text);
}

/**
 * The line under a figure. When the note lacks something it names, the sentence would have a hole: then what
 * is there is said on its own, with its label.
 */
export function noteText(data: Record<string, unknown>, note: Figure["note"]): string | undefined {
  if (!note) return undefined;
  const parts = note.map((part) => (typeof part === "string" ? part : valueText(data, part)));
  if (parts.every((part) => part !== undefined))
    // A line never ends inside "81.45–93.39".
    return parts.join("").replace(/(?<=\d)–(?=\d)/g, "\u2060–\u2060");
  const said = note.flatMap((part, i) => {
    if (typeof part === "string" || parts[i] === undefined) return [];
    return [`${part.label} ${parts[i]}${part.unit ? unitText(part.unit) : ""}`];
  });
  return said.length > 0 ? said.join(", ") : undefined;
}
