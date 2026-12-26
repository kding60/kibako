// The one-line formats a section's list items use. Each reads what a person would naturally type.
import { plain } from "./text.ts";

const FRACTIONS: Record<string, number> = {
  "¼": 1 / 4,
  "½": 1 / 2,
  "¾": 3 / 4,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};

const UNITS =
  "g|kg|mg|ml|l|oz|lbs?|pounds?|tsp|tbsp|teaspoons?|tablespoons?|cups?|pints?|quarts?|cloves?|pieces?|slices?|sprigs?|sticks?|cans?|tins?|packs?|packets?|blocks?|bunch(?:es)?|handfuls?|pinch(?:es)?|dash(?:es)?|cm|m|in|ft";

const NUMBER = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.]\d+)?\s*[¼½¾⅓⅔⅛⅜⅝⅞]|\d+(?:[.]\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞]`;
// A quantity must end at a space or at a unit ("200g"), so "7-minute eggs" and "2% milk" are left alone.
const QUANTITY = new RegExp(`^(${NUMBER})(?:\\s*(${UNITS})\\.?(?=\\s)|(?=\\s))\\s+(.+)$`, "i");
/** "1–1.5 tbsp honey": which end to scale is not ours to guess, so ranges stay as written. */
const RANGE = new RegExp(`^(?:${NUMBER})\\s*(?:-|–|—|to)\\s*(?:${NUMBER})`, "i");

function toNumber(text: string): number | undefined {
  let total = 0;
  const glyph = /[¼½¾⅓⅔⅛⅜⅝⅞]/.exec(text)?.[0];
  if (glyph) total += FRACTIONS[glyph] ?? 0;
  for (const part of text
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/, "")
    .trim()
    .split(/\s+/)) {
    if (part === "") continue;
    const [a, b] = part.split("/").map(Number);
    if (a === undefined || Number.isNaN(a) || (b !== undefined && !(b > 0))) return undefined;
    total += b === undefined ? a : a / b;
  }
  return total > 0 ? Math.round(total * 1000) / 1000 : undefined;
}

export interface CheckItem {
  item: string;
  quantity?: number;
  unit?: string;
  note?: string;
}

/** "200 g rice noodles (soaked)" → quantity, unit, item and note; anything else is just the item. */
export function parseCheckItem(source: string, quantities: boolean): CheckItem {
  let text = plain(source.replace(/^\[.\]\s+/, ""));
  let note: string | undefined;
  const paren = /^(.*\S)\s+\(([^()]+)\)$/.exec(text);
  if (paren?.[1] && paren[2]) {
    text = paren[1];
    note = paren[2].trim();
  }
  const base = note ? { note } : {};
  if (quantities && !RANGE.test(text)) {
    const m = QUANTITY.exec(text);
    const quantity = m?.[1] ? toNumber(m[1]) : undefined;
    if (m?.[3] && quantity !== undefined) {
      return { item: m[3], quantity, ...(m[2] ? { unit: m[2] } : {}), ...base };
    }
  }
  return { item: text, ...base };
}

export interface TaskItem {
  what: string;
  done: boolean;
  due?: string;
}

const TASK = /^\[(.)\]\s+(.*)$/;
const DUE = /\s*(?:\(due:?\s+(\S+?)\)|📅\s*(\S+))\s*$/iu;

/** "[ ] Send the plan (due 2026-12-28)". `boxed` is false when the item has no checkbox. */
export function parseTaskItem(source: string): { item: TaskItem; boxed: boolean; badDue?: string } {
  const m = TASK.exec(source);
  const done = m !== null && m[1] !== " ";
  let text = m?.[2] ?? source;
  const due = DUE.exec(text);
  const date = due?.[1] ?? due?.[2];
  if (due) text = text.slice(0, due.index);
  const item: TaskItem = { what: plain(text), done };
  if (date === undefined) return { item, boxed: m !== null };
  if (!isIsoDate(date)) return { item, boxed: m !== null, badDue: date };
  return { item: { ...item, due: date }, boxed: m !== null };
}

/** The line of a task with this date in place of its own, or after it when it has none. */
export function dueTask(line: string, due: string): string {
  const old = DUE.exec(line);
  const date = old?.[1] ?? old?.[2];
  if (!old || date === undefined) return `${line.trimEnd()} (due ${due})`;
  const at = old.index + old[0].lastIndexOf(date);
  return line.slice(0, at) + due + line.slice(at + date.length);
}

/** Ways a log entry can have happened: a trailing "(call)" becomes the entry's icon and label. */
export const LOG_KINDS = ["in person", "call", "video", "message", "email", "event"] as const;

export interface LogItem {
  date: string;
  what: string;
  how?: string;
}

/**
 * "2026-12-01: Lunch in town (in person)"; null when it does not start with a date and some text. Where only
 * the days are counted (`bare`), the date says enough.
 */
export function parseLogItem(source: string, bare = false): LogItem | null {
  const m = /^(\d{4}-\d{2}-\d{2})\s*(?::|–|—|-)?\s*(.*)$/.exec(plain(source));
  if (!m?.[1] || !isIsoDate(m[1])) return null;
  // Nothing else may be there: a picture or a link is not words, but it is the person's.
  if (!m[2]) return bare && /^[\d-]{10}\s*[:–—-]?$/.test(source.trim()) ? { date: m[1], what: "" } : null;
  const how = /^(.*\S)\s+\(([^()]+)\)$/.exec(m[2]);
  const kind = how?.[2]?.trim().toLowerCase().replace(/_/g, " ");
  if (how?.[1] && kind && (LOG_KINDS as readonly string[]).includes(kind)) {
    return { date: m[1], what: how[1], how: kind.replace(" ", "_") };
  }
  return { date: m[1], what: m[2] };
}

export function isIsoDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(text);
}

/** Minutes from 25, "25 min", "1h 30m" or "1.5 hours". */
export function parseMinutes(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const m = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?|r)?)?\s*(?:(\d+)\s*(?:m(?:in(?:ute)?s?)?)?)?$/i.exec(
    value.trim(),
  );
  if (!m || (m[1] === undefined && m[2] === undefined)) return value;
  return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0));
}
