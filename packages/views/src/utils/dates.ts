// Date parsing/formatting for the `date` renderer, the timeline and lists of notes. Pure.
// Calendar dates ("YYYY-MM-DD") are treated as UTC days so they never shift with the viewer's zone.
import { parseDay, relativeDays } from "@core/vault/view";

export type DateStyle = "medium" | "long" | "relative";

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
  const day = parseDay(s);
  if (day) return day.kind === "month_day" ? day : { kind: "date", date: new Date(day.day * DAY_MS) };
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

// Making a formatter costs far more than using it, and a table can have a date in thousands of lines.
const formats = new Map<string, Intl.DateTimeFormat>();
function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  const made = formats.get(key) ?? new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  formats.set(key, made);
  return made.format(date);
}

function absolute(p: ParsedDate, style: Exclude<DateStyle, "relative">): string {
  if (p.kind === "month_day") {
    const d = new Date(Date.UTC(2000, p.month - 1, p.day));
    return format(d, { month: style === "long" ? "long" : "short", day: "numeric" });
  }
  return format(p.date, { dateStyle: style, ...(p.kind === "instant" ? { timeStyle: "short" } : {}) });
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
  // Days turn at the viewer's own midnight, not in Greenwich.
  const dayOf = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const today = dayOf(now);
  const day = p.kind === "date" ? p.date.getTime() : dayOf(p.date);
  const days = Math.round((day - today) / DAY_MS);
  return relativeDays(days);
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
