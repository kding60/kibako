// Which "why now" lines a record has today. Pure: the clock (now and the reader's IANA zone) is passed
// in, so cards, pages, collection groups and Home all give the same answer.
import { getField } from "./get-field.ts";
import { isPlainObject } from "./json.ts";
import type { SignalRule, SignalTone } from "./view.ts";

export interface SignalClock {
  now: Date;
  /** IANA zone whose calendar day is "today" (the viewer's). Missing or unknown → UTC. */
  timeZone?: string;
}

export interface Signal {
  text: string;
  tone: SignalTone;
  icon?: string;
}

export interface SignalRecord {
  data: Record<string, unknown>;
}

const DAY_MS = 86_400_000;
const rtf = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
const dayFormats = new Map<string, Intl.DateTimeFormat>();

function dayFormat(timeZone: string): Intl.DateTimeFormat {
  let f = dayFormats.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    } catch {
      f = dayFormat("UTC");
    }
    dayFormats.set(timeZone, f);
  }
  return f;
}

/** Day number (whole days since 1970-01-01) of the calendar day `date` falls on in `timeZone`. */
export function zonedDayNumber(date: Date, timeZone = "UTC"): number {
  const parts = dayFormat(timeZone).formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Math.round(Date.UTC(part("year"), part("month") - 1, part("day")) / DAY_MS);
}

/** Today's day number in the clock's zone (UTC when it has none or an unknown one). */
export function todayNumber(clock: SignalClock): number {
  return zonedDayNumber(clock.now, clock.timeZone ?? "UTC");
}

export type ParsedDay = { kind: "date"; day: number } | { kind: "month_day"; month: number; day: number };

/** A real "YYYY-MM-DD" → its day number; "--MM-DD" → month and day; anything else, 31 February too → undefined. */
export function parseDay(value: unknown): ParsedDay | undefined {
  if (typeof value !== "string") return undefined;
  const s = value.trim();
  const md = /^--(\d{2})-(\d{2})$/.exec(s);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    // A leap year, so that 29 February is a day.
    if (new Date(Date.UTC(2000, month - 1, day)).getUTCDate() !== day || month < 1 || month > 12)
      return undefined;
    return { kind: "month_day", month, day };
  }
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!d) return undefined;
  const ms = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
  if (new Date(ms).toISOString().slice(0, 10) !== s) return undefined;
  return { kind: "date", day: Math.round(ms / DAY_MS) };
}

/** Days from `today` to the next time the value's day and month come round. */
function daysUntilNext(value: unknown, today: number): number | undefined {
  const p = parseDay(value);
  if (!p) return undefined;
  const t = new Date(today * DAY_MS);
  const date = p.kind === "date" ? new Date(p.day * DAY_MS) : undefined;
  const month = p.kind === "month_day" ? p.month - 1 : (date?.getUTCMonth() ?? 0);
  const day = p.kind === "month_day" ? p.day : (date?.getUTCDate() ?? 1);
  let next = Date.UTC(t.getUTCFullYear(), month, day) / DAY_MS;
  if (next < today) next = Date.UTC(t.getUTCFullYear() + 1, month, day) / DAY_MS;
  return Math.round(next - today);
}

/** "today", "tomorrow", "in 12 days", "3 weeks ago", "2 months ago". */
export function relativeDays(days: number): string {
  const abs = Math.abs(days);
  if (abs < 14) return rtf.format(days, "day");
  if (abs < 60) return rtf.format(Math.round(days / 7), "week");
  if (abs < 365 && Math.round(abs / 30) < 12) return rtf.format(Math.round(days / 30), "month");
  return rtf.format(Math.round(days / 365) || Math.sign(days), "year");
}

/** Half a year: the nearest "Jan 9" is the one meant. */
const NEAR = 182;
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monthDayYear = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * A day as people say it, relative to today: "today", "tomorrow", "yesterday", the weekday within the
 * coming week ("Friday"), otherwise the date ("Dec 19", with its year once the day alone could mean another).
 */
export function dayPhrase(days: number, today: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const date = new Date((today + days) * DAY_MS);
  if (days > 1 && days < 7) return weekday.format(date);
  const sameYear = date.getUTCFullYear() === new Date(today * DAY_MS).getUTCFullYear();
  return (sameYear || Math.abs(days) <= NEAR ? monthDay : monthDayYear).format(date);
}

function dateTokens(days: number, today: number): Record<string, string> {
  return { relative: relativeDays(days), day: dayPhrase(days, today) };
}

/** Fills {relative} / {day} / {value}; undefined if a token has no value (no match then). */
function fill(label: string, tokens: Record<string, string | undefined>): string | undefined {
  let missing = false;
  const text = label.replace(/\{(relative|day|value)\}/g, (_match, key: string) => {
    const value = tokens[key];
    if (value === undefined) missing = true;
    return value ?? "";
  });
  return missing ? undefined : text;
}

export interface OpenItem {
  /** Position in the stored array. */
  index: number;
  label: string;
  /** Days from today to the item's date (negative = overdue); undefined when undated. */
  days?: number;
}

/**
 * Open items of an array (done key not true), most urgent first: dated items by date (so overdue
 * ones lead), then undated items, each in stored order. Items without a label are skipped.
 */
export function openItems(
  value: unknown,
  keys: { label_key: string; date_key: string; done_key: string },
  today: number,
): OpenItem[] {
  if (!Array.isArray(value)) return [];
  const out: OpenItem[] = [];
  value.forEach((item, index) => {
    if (!isPlainObject(item)) return;
    if (item[keys.done_key] === true) return;
    const label = item[keys.label_key];
    if (typeof label !== "string" || label.trim() === "") return;
    const date = parseDay(item[keys.date_key]);
    out.push({ index, label, ...(date?.kind === "date" ? { days: date.day - today } : {}) });
  });
  return out.sort((a, b) => {
    if (a.days !== undefined && b.days !== undefined) return a.days - b.days || a.index - b.index;
    if (a.days !== undefined) return -1;
    if (b.days !== undefined) return 1;
    return a.index - b.index;
  });
}

type Matched = Signal & { days?: number };

/** The rule's line for this record, or undefined when it does not match. */
function match(rule: SignalRule, record: SignalRecord, today: number): Matched | undefined {
  const value = getField(record.data, rule.field);
  let days: number | undefined;
  let item: string | undefined;
  switch (rule.when) {
    case "upcoming":
      days = daysUntilNext(value, today);
      if (days === undefined || days > rule.within_days) return undefined;
      break;
    case "equals":
      if (value !== rule.value) return undefined;
      break;
    case "open_item": {
      const within = rule.within_days ?? Number.POSITIVE_INFINITY;
      const first = openItems(value, rule, today).find(({ days: d }) => {
        if (rule.due === "undated") return d === undefined;
        if (d === undefined) return false;
        return rule.due === "overdue" ? d < 0 : d >= 0 && d <= within;
      });
      if (!first) return undefined;
      days = first.days;
      item = first.label;
      break;
    }
  }
  const text = fill(rule.label, { value: item, ...(days === undefined ? {} : dateTokens(days, today)) });
  if (text === undefined) return undefined;
  return {
    text,
    tone: rule.tone ?? "neutral",
    ...(rule.icon ? { icon: rule.icon } : {}),
    ...(days === undefined ? {} : { days }),
  };
}

function signalOf({ days: _days, ...signal }: Matched): Signal {
  return signal;
}

/** The first rule that matches: a card's signal line. */
export function firstSignal(
  rules: readonly SignalRule[],
  record: SignalRecord,
  clock: SignalClock,
): Signal | undefined {
  const today = todayNumber(clock);
  for (const rule of rules) {
    const m = match(rule, record, today);
    if (m) return signalOf(m);
  }
  return undefined;
}

/**
 * Every matching rule, but at most one per field (the first in rule order): the page's "why now" strip.
 * Two rules about the same tasks never both show, while different fields stand side by side.
 */
export function evaluateSignalStrip(
  rules: readonly SignalRule[],
  record: SignalRecord,
  clock: SignalClock,
): Signal[] {
  const today = todayNumber(clock);
  const seen = new Set<string>();
  const out: Signal[] = [];
  for (const rule of rules) {
    if (seen.has(rule.field)) continue;
    const m = match(rule, record, today);
    if (!m) continue;
    seen.add(rule.field);
    out.push(signalOf(m));
  }
  return out;
}

/** Dated lines first, soonest (or longest overdue) first; undated after, in the given order. */
function byUrgency<T extends { days?: number; i: number }>(a: T, b: T): number {
  const da = a.days;
  const db = b.days;
  if (da !== undefined && db !== undefined) return da - db || a.i - b.i;
  if (da !== undefined) return -1;
  if (db !== undefined) return 1;
  return a.i - b.i;
}

export interface SectionGroup<T extends SignalRecord> {
  title: string;
  items: { record: T; signal: Signal }[];
}

/**
 * Attention groups for a collection (`collection.sections`): each record joins the first
 * group with a matching rule, the rule's line is its reason. A group is ordered by urgency: dated
 * lines first (the longest overdue, then the soonest), undated after, in the given record order.
 */
export function groupBySignals<T extends SignalRecord>(
  groups: readonly { title: string; rules: readonly SignalRule[] }[],
  records: readonly T[],
  clock: SignalClock,
): SectionGroup<T>[] {
  const today = todayNumber(clock);
  const taken = new Set<T>();
  return groups.map((group) => {
    const found: { record: T; signal: Signal; days?: number; i: number }[] = [];
    records.forEach((record, i) => {
      if (taken.has(record)) return;
      for (const rule of group.rules) {
        const m = match(rule, record, today);
        if (!m) continue;
        taken.add(record);
        found.push({ record, signal: signalOf(m), days: m.days, i });
        return;
      }
    });
    found.sort(byUrgency);
    return { title: group.title, items: found.map(({ record, signal }) => ({ record, signal })) };
  });
}

export interface Highlight<R extends SignalRecord> {
  record: R;
  signal: Signal;
}

/**
 * Home's "Coming up" across types: each record's first matching `collection.highlights` rule of each
 * kind (a promise due on Saturday doesn't hide a birthday on Tuesday),
 * ordered by date (the longest overdue first, then the soonest; undated lines after), at most `limit`.
 */
export function collectHighlights<R extends SignalRecord>(
  sources: readonly { rules: readonly SignalRule[] | undefined; records: readonly R[] }[],
  clock: SignalClock,
  limit: number,
): Highlight<R>[] {
  const today = todayNumber(clock);
  const found: { record: R; signal: Signal; days?: number; i: number }[] = [];
  for (const { rules, records } of sources) {
    if (!rules || rules.length === 0) continue;
    for (const record of records) {
      const kinds = new Set<string>();
      for (const rule of rules) {
        const m = kinds.has(rule.when) ? null : match(rule, record, today);
        if (!m) continue;
        kinds.add(rule.when);
        found.push({ record, signal: signalOf(m), days: m.days, i: found.length });
      }
    }
  }
  return found
    .sort(byUrgency)
    .slice(0, limit)
    .map(({ record, signal }) => ({ record, signal }));
}

export interface DatedLine<R extends SignalRecord> extends Highlight<R> {
  /** YYYY-MM-DD */
  date: string;
}

/** What a rule says when its day is known already: "{value} · due {day}" → "{value}", "Birthday {day}" → "Birthday". */
const withoutDay = ({ when, label }: SignalRule) =>
  label.replace(when === "upcoming" ? /\s*\{(?:day|relative)\}/g : /\s*·[^·{]*\{(?:day|relative)\}/g, "");

/**
 * A calendar's lines: every open item due and every yearly date in a month (YYYY-MM), however far off, by day.
 * Unlike a highlight, a line does not name its day.
 */
export function datedLines<R extends SignalRecord>(
  sources: readonly { rules: readonly SignalRule[] | undefined; records: readonly R[] }[],
  month: string,
  clock: SignalClock,
): DatedLine<R>[] {
  const today = todayNumber(clock);
  const [year = 0, number = 1] = month.split("-").map(Number);
  const first = Date.UTC(year, number - 1, 1) / DAY_MS;
  const last = Date.UTC(year, number, 0) / DAY_MS;
  const found: (DatedLine<R> & { day: number })[] = [];
  const add = (record: R, rule: SignalRule, day: number, value?: string) => {
    const text = day >= first && day <= last ? fill(withoutDay(rule), { value }) : undefined;
    if (text === undefined) return;
    const signal = { text, tone: rule.tone ?? "neutral", ...(rule.icon ? { icon: rule.icon } : {}) };
    found.push({ record, signal, day, date: new Date(day * DAY_MS).toISOString().slice(0, 10) });
  };
  for (const { rules = [], records } of sources)
    for (const record of records)
      for (const rule of rules) {
        const value = getField(record.data, rule.field);
        if (rule.when === "open_item" && rule.due !== "undated")
          for (const { label, days } of openItems(value, rule, today))
            if (days !== undefined && days < 0 === (rule.due === "overdue"))
              add(record, rule, today + days, label);
        if (rule.when === "upcoming") {
          // The day it comes round on or after the first; a birthday is on no calendar before the birth.
          const until = daysUntilNext(value, first);
          const born = parseDay(value);
          if (until !== undefined && !(born?.kind === "date" && born.day > first + until))
            add(record, rule, first + until);
        }
      }
  return found.sort((a, b) => a.day - b.day).map(({ day: _day, ...line }) => line);
}
