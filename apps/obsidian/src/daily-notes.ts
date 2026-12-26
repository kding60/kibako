// Which ordinary notes are daily notes, and what of them the Journal shows. No Obsidian here.
import { headingWords, type Part, startOf } from "@core/vault";
import { folderKey } from "./other-notes.ts";

/** What Obsidian's own Daily notes is set to. */
export interface DailyNotes {
  /** "" for the top of the vault. */
  folder: string;
  /** A Moment.js format; with slashes in it, the days are in folders of their own. */
  format: string;
  /** The note a new day starts from; "" for none. */
  template: string;
}

export const DAY_FORMAT = "YYYY-MM-DD";

export const inFolder = (path: string, folder: string): boolean =>
  folderKey(folder) === "" || path.toLowerCase().startsWith(`${folderKey(folder)}/`);

/** "daily/2026/2026-12-22.md" in the folder "daily" → "2026/2026-12-22", for the format to read. */
export function dayName(path: string, folder: string): string | null {
  if (!inFolder(path, folder) || !path.toLowerCase().endsWith(".md")) return null;
  const key = folderKey(folder);
  return path.slice(key === "" ? 0 : key.length + 1, -".md".length);
}

const COMMON = 10;

/**
 * The headings worth reading by themselves: those on more than one day, in the order the newest day has them.
 * A heading written once, such as a meeting's, would only make the menu long.
 */
export function commonHeadings(days: readonly (readonly string[])[]): string[] {
  const found = new Map<string, { name: string; days: number }>();
  for (const headings of days)
    for (const name of new Map(headings.map((h) => [h.toLowerCase(), h])).values()) {
      const known = found.get(name.toLowerCase());
      if (known) known.days += 1;
      else found.set(name.toLowerCase(), { name, days: 1 });
    }
  const common = [...found.values()].filter((h) => h.days > 1);
  const least = common.map((h) => h.days).sort((a, b) => b - a)[COMMON - 1] ?? 0;
  return common
    .filter((h) => h.days >= least)
    .slice(0, COMMON)
    .map((h) => h.name);
}

export const sameHeading = (a: string | null, b: string): boolean =>
  a !== null && headingWords(a).toLowerCase() === b.toLowerCase();

/** One day as the Journal shows it. */
export interface Entry<D> {
  day: D;
  /** `cut`: the rest of it is only in the note. */
  parts: (Part & { cut: boolean })[];
}

/** Of each part, when the whole day is shown, and when only one heading is. */
const PART = { lines: 8, letters: 480 };
const ALONE = { lines: 40, letters: 2400 };

/**
 * The newest `shown` days, or the newest that have something under `heading`, and whether there are more. Days
 * are read a few at a time, so that years of them cost nothing until they are asked for.
 */
export async function entriesOf<D>(
  days: readonly D[],
  heading: string | null,
  shown: number,
  read: (day: D) => Promise<Part[]>,
): Promise<{ entries: Entry<D>[]; more: boolean }> {
  const entries: Entry<D>[] = [];
  const step = shown + 1;
  for (let at = 0; at < days.length && entries.length <= shown; at += step) {
    const some = days.slice(at, at + step);
    const texts = await Promise.all(some.map(read));
    some.forEach((day, i) => {
      const all = texts[i] ?? [];
      const wanted = heading === null ? all : all.filter((p) => sameHeading(p.heading, heading));
      if (heading !== null && wanted.length === 0) return;
      const most = heading === null ? PART : ALONE;
      entries.push({ day, parts: wanted.map((p) => ({ heading: p.heading, ...startOf(p.text, most) })) });
    });
  }
  return { entries: entries.slice(0, shown), more: entries.length > shown };
}

/** Neighbours in the same month, under its name. */
export function byMonth<T extends { day: { date: string } }>(
  entries: readonly T[],
): { month: string; entries: T[] }[] {
  const months: { month: string; entries: T[] }[] = [];
  for (const entry of entries) {
    const month = entry.day.date.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.entries.push(entry);
    else months.push({ month, entries: [entry] });
  }
  return months;
}

/** A day's date, "YYYY-MM-DD", from the parts of a local or a UTC one. */
const dateOf = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** "2026-12", 1 → "2027-01". */
export function monthFrom(month: string, by: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return dateOf(year, number - 1 + by, 1).slice(0, 7);
}

/** The weeks of a month, seven places each from `firstDay` (0 is Sunday); null where another month's days are. */
export function weeksOf(month: string, firstDay: number): (string | null)[][] {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const before = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() - firstDay + 7) % 7;
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((before + length) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, i) => {
      const day = week * 7 + i - before + 1;
      return day < 1 || day > length ? null : dateOf(year, number - 1, day);
    }),
  );
}

/** Obsidian's words in a template, for the day the note is about, which need not be today. */
export function filledIn(template: string, title: string, format: (as: string) => string): string {
  return template
    .replace(/\{\{title\}\}/gi, () => title)
    .replace(/\{\{(date|time)(?::(.*?))?\}\}/gi, (_, what: string, as?: string) =>
      format(as || (what.toLowerCase() === "date" ? DAY_FORMAT : "HH:mm")),
    );
}
