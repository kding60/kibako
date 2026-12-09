// Date parsing/formatting for the `date` renderer, timeline block and activity lists. Pure.
// Calendar dates ("YYYY-MM-DD") are treated as UTC days so they never shift with the viewer's zone.

export type DateStyle = "short" | "medium" | "long" | "relative";

export type ParsedDate =
  | { kind: "date"; date: Date } // calendar day, UTC midnight
  | { kind: "month_day"; month: number; day: number } // "--MM-DD" (year unknown)
  | { kind: "instant"; date: Date };

const DAY_MS = 86_400_000;

export function parseDateValue(value: unknown): ParsedDate | undefined {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? undefined : { kind: "instant", date: value };
  if (typeof value !== "string") return undefined;
  const s = value.trim();
  const md = /^--(\d{2})-(\d{2})$/.exec(s);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
    return { kind: "month_day", month, day };
  }
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (d) {
    const date = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])));
    return Number.isNaN(date.getTime()) ? undefined : { kind: "date", date };
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const date = new Date(s);
    return Number.isNaN(date.getTime()) ? undefined : { kind: "instant", date };
  }
  return undefined;
}

/** Sort key (ms) for timelines; undefined for unparseable values (sorted last). */
export function dateSortKey(value: unknown): number | undefined {
  const p = parseDateValue(value);
  if (!p) return undefined;
  if (p.kind === "month_day") return Date.UTC(2000, p.month - 1, p.day);
  return p.date.getTime();
}

function absolute(p: ParsedDate, style: Exclude<DateStyle, "relative">): string {
  if (p.kind === "month_day") {
    const d = new Date(Date.UTC(2000, p.month - 1, p.day));
    return new Intl.DateTimeFormat("en-US", {
      month: style === "short" ? "numeric" : style === "long" ? "long" : "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(d);
  }
  if (p.kind === "date") {
    return new Intl.DateTimeFormat("en-US", { dateStyle: style, timeZone: "UTC" }).format(p.date);
  }
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: style,
    timeStyle: "short",
    timeZone: "UTC",
  }).format(p.date);
}

const rtf = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

function relative(p: ParsedDate, now: Date): string {
  if (p.kind === "month_day") return absolute(p, "medium");
  if (p.kind === "instant") {
    const diffSec = Math.round((p.date.getTime() - now.getTime()) / 1000);
    const abs = Math.abs(diffSec);
    if (abs < 45) return "just now";
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
    if (abs < DAY_MS / 1000) return rtf.format(Math.round(diffSec / 3600), "hour");
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const day =
    p.kind === "date"
      ? p.date.getTime()
      : Date.UTC(p.date.getUTCFullYear(), p.date.getUTCMonth(), p.date.getUTCDate());
  const days = Math.round((day - today) / DAY_MS);
  const absDays = Math.abs(days);
  if (absDays < 7) return rtf.format(days, "day");
  if (absDays < 30) return rtf.format(Math.trunc(days / 7), "week");
  if (absDays < 365) return rtf.format(Math.trunc(days / 30), "month");
  return rtf.format(Math.trunc(days / 365), "year");
}

export interface FormattedDate {
  text: string;
  /** Long absolute form for the tooltip / title. */
  title: string;
  /** Machine-readable value for <time dateTime>. */
  iso: string;
}

export function formatDateValue(
  value: unknown,
  style: DateStyle = "medium",
  now: Date = new Date(),
): FormattedDate | undefined {
  const p = parseDateValue(value);
  if (!p) return undefined;
  const iso =
    p.kind === "month_day"
      ? `--${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`
      : p.kind === "date"
        ? p.date.toISOString().slice(0, 10)
        : p.date.toISOString();
  const title = p.kind === "instant" ? `${absolute(p, "long")} UTC` : absolute(p, "long");
  const text = style === "relative" ? relative(p, now) : absolute(p, style);
  return { text, title, iso };
}

/** "YYYY-MM-DD" of an instant as a calendar day in `timeZone`. */
export function zonedDay(date: Date, timeZone = "UTC"): string {
  // en-CA prints ISO order; formatToParts keeps this independent of locale punctuation.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

/**
 * Heading for a day in a ledger: "Today", "Yesterday", then "Thursday, Dec 3" within the week,
 * "Nov 12" within the year and "Nov 12, 2025" beyond it. `day` and `today` are calendar days
 * ("YYYY-MM-DD") already resolved in the viewer's zone (see `zonedDay`).
 */
export function dayLabel(day: string, today: string): string {
  const days = dayNumber(today) - dayNumber(day);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const thisWeek = days > 1 && days < 7;
  return new Intl.DateTimeFormat("en-US", {
    ...(thisWeek ? { weekday: "long" } : {}),
    month: "short",
    day: "numeric",
    ...(thisWeek || day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

/** Clock time of an instant in `timeZone`: "2:14 PM". */
export function clockTime(date: Date, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(date);
}

/** Date and clock time in `timeZone`: "Dec 3, 2:14 PM", with the year when it is not `now`'s. */
export function dateTimeText(date: Date, timeZone = "UTC", now: Date = new Date()): string {
  const sameYear = zonedDay(date, timeZone).slice(0, 4) === zonedDay(now, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

/** The full moment for a tooltip, naming the zone: "December 3, 2026 at 2:14 PM GMT+1". */
export function fullDateTime(date: Date, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone,
  })
    .format(date)
    .concat(" ", zoneAbbreviation(date, timeZone));
}

function zoneAbbreviation(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(date);
  return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}

export interface DayGroup<T> {
  /** "YYYY-MM-DD" in the viewer's zone. */
  iso: string;
  label: string;
  items: T[];
}

/**
 * Consecutive items that share a calendar day in `timeZone`, in the order given (newest first for
 * activity). The same zone must be used for the clock time printed on each row, so a row never sits
 * under a heading its own time contradicts.
 */
export function groupByDay<T extends { createdAt: Date | string }>(
  items: T[],
  now: Date = new Date(),
  timeZone = "UTC",
): DayGroup<T>[] {
  const today = zonedDay(now, timeZone);
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const date = item.createdAt instanceof Date ? item.createdAt : new Date(item.createdAt);
    const iso = zonedDay(date, timeZone);
    const last = groups.at(-1);
    if (last && last.iso === iso) last.items.push(item);
    else groups.push({ iso, label: dayLabel(iso, today), items: [item] });
  }
  return groups;
}

/** A length of time in words, for gaps in a timeline: "9 days", "3 weeks", "5 months", "2 years". */
export function spanText(days: number): string {
  const d = Math.max(0, Math.round(days));
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (d < 14) return unit(d, "day");
  if (d < 60) return unit(Math.round(d / 7), "week");
  if (d < 365 && Math.round(d / 30) < 12) return unit(Math.round(d / 30), "month");
  return unit(Math.max(1, Math.round(d / 365)), "year");
}

/** Whole UTC days from `a` to `b` (both sort keys in ms, e.g. from dateSortKey). */
export function daysBetween(a: number, b: number): number {
  return Math.round((b - a) / DAY_MS);
}
