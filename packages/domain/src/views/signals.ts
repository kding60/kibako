// Signal evaluation (spec 01 "signal rules"): which "why now" lines a record has today. Pure: the
// clock (now + the viewer's IANA zone) is injected. Shared by the dashboard (cards, the detail strip,
// collection sections, Home) and anything server-side that needs the same answers (a digest, a
// future MCP read), so the rules mean one thing everywhere.
import { getField } from "./get-field.ts";
import type { SignalContextRule, SignalRule, SignalTone } from "./schema.ts";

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
  createdAt?: Date | string;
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

type ParsedDay = { kind: "date"; day: number } | { kind: "month_day"; month: number; day: number };

/** "YYYY-MM-DD" (a real date) → its day number; "--MM-DD" → month and day; anything else → undefined. */
function parseDay(value: unknown): ParsedDay | undefined {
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
  if (!d) return undefined;
  const ms = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
  if (Number.isNaN(ms) || new Date(ms).getUTCDate() !== Number(d[3])) return undefined;
  return { kind: "date", day: Math.round(ms / DAY_MS) };
}

/** Days from `today` to the value's day; month-day values (and `annual`) use the next occurrence. */
function daysUntil(value: unknown, today: number, annual: boolean): number | undefined {
  const p = parseDay(value);
  if (!p) return undefined;
  if (p.kind === "date" && !annual) return p.day - today;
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
 * coming week ("Friday"), otherwise the date ("Dec 19", with the year when it is not this year's).
 */
export function dayPhrase(days: number, today: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const date = new Date((today + days) * DAY_MS);
  if (days > 1 && days < 7) return weekday.format(date);
  const sameYear = date.getUTCFullYear() === new Date(today * DAY_MS).getUTCFullYear();
  return (sameYear ? monthDay : monthDayYear).format(date);
}

function dateTokens(days: number, today: number): Record<string, string> {
  return { relative: relativeDays(days), day: dayPhrase(days, today) };
}

/** Fills {relative} / {day} / {count} / {value}; undefined if a token has no value (no match then). */
function fill(label: string, tokens: Record<string, string | undefined>): string | undefined {
  let missing = false;
  const text = label.replace(/\{(relative|day|count|value)\}/g, (_match, key: string) => {
    const value = tokens[key];
    if (value === undefined) missing = true;
    return value ?? "";
  });
  return missing ? undefined : text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPresent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function scalarText(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number") return Number.isFinite(value) ? numberFormat.format(value) : undefined;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const list = value.filter((v): v is string => typeof v === "string" && v.trim() !== "");
    return list.length > 0 ? list.join(", ") : undefined;
  }
  return undefined;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** Every date ("YYYY-MM-DD") the sources hold: a date field, or `key` of each item of an array field. */
function sourceDates(data: Record<string, unknown>, sources: readonly { field: string; key?: string }[]) {
  const days: number[] = [];
  for (const source of sources) {
    const value = getField(data, source.field);
    const values = source.key === undefined ? [value] : Array.isArray(value) ? value : [];
    for (const v of values) {
      const raw =
        source.key === undefined
          ? v
          : isRecord(v) && Object.hasOwn(v, source.key)
            ? v[source.key]
            : undefined;
      const p = parseDay(raw);
      if (p?.kind === "date") days.push(p.day);
    }
  }
  return days;
}

/**
 * The latest date ("YYYY-MM-DD") held by any of the sources, ignoring dates after `today` (a day
 * number, see `todayNumber`) when given. The Relationships "last contact on record" is this over
 * `last_contact_date` and the touchpoints' `date`: computed when read, never stored.
 */
export function latestDate(
  data: Record<string, unknown>,
  sources: readonly { field: string; key?: string }[],
  today?: number,
): string | undefined {
  const days = sourceDates(data, sources).filter((d) => today === undefined || d <= today);
  if (days.length === 0) return undefined;
  return new Date(Math.max(...days) * DAY_MS).toISOString().slice(0, 10);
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
  keys: { label_key: string; date_key?: string; done_key?: string },
  today: number,
): OpenItem[] {
  if (!Array.isArray(value)) return [];
  const out: OpenItem[] = [];
  value.forEach((item, index) => {
    if (!isRecord(item)) return;
    if (keys.done_key !== undefined && item[keys.done_key] === true) return;
    const label = item[keys.label_key];
    if (typeof label !== "string" || label.trim() === "") return;
    const date = keys.date_key === undefined ? undefined : parseDay(item[keys.date_key]);
    out.push({ index, label, ...(date?.kind === "date" ? { days: date.day - today } : {}) });
  });
  return out.sort((a, b) => {
    if (a.days !== undefined && b.days !== undefined) return a.days - b.days || a.index - b.index;
    if (a.days !== undefined) return -1;
    if (b.days !== undefined) return 1;
    return a.index - b.index;
  });
}

type AnyRule = SignalRule | SignalContextRule;

interface Match {
  text: string;
  days?: number;
}

/** The fields a rule reads ("created_at" for `created_within`): the strip shows one line per field. */
function ruleFields(rule: AnyRule): string[] {
  if (rule.when === "created_within") return ["created_at"];
  if (rule.when === "latest_date") return rule.sources.map((s) => s.field);
  return [rule.field];
}

/** The rule's label, or its `labels_by` word for the record's value of that field ("Reading"). */
function labelOf(rule: AnyRule, record: SignalRecord): string {
  if (!rule.labels_by) return rule.label;
  const value = getField(record.data, rule.labels_by.field);
  return (
    (typeof value === "string" && Object.hasOwn(rule.labels_by.labels, value)
      ? rule.labels_by.labels[value]
      : undefined) ?? rule.label
  );
}

function matchOne(rule: AnyRule, record: SignalRecord, today: number, timeZone: string): Match | undefined {
  switch (rule.when) {
    case "created_within": {
      if (record.createdAt === undefined) return undefined;
      const created = new Date(record.createdAt);
      if (Number.isNaN(created.getTime())) return undefined;
      const days = zonedDayNumber(created, timeZone) - today;
      if (-days > rule.days || days > 0) return undefined;
      const text = fill(labelOf(rule, record), dateTokens(days, today));
      return text === undefined ? undefined : { text, days };
    }
    case "upcoming": {
      const days = daysUntil(getField(record.data, rule.field), today, rule.annual === true);
      if (days === undefined || days < 0 || days > rule.within_days) return undefined;
      const text = fill(labelOf(rule, record), dateTokens(days, today));
      return text === undefined ? undefined : { text, days };
    }
    case "older_than": {
      const days = daysUntil(getField(record.data, rule.field), today, false);
      if (days === undefined || -days < rule.days) return undefined;
      const text = fill(labelOf(rule, record), dateTokens(days, today));
      return text === undefined ? undefined : { text, days };
    }
    case "latest_date": {
      const iso = latestDate(record.data, rule.sources, today);
      const days = iso === undefined ? undefined : daysUntil(iso, today, false);
      if (days === undefined) return undefined;
      if (rule.within_days !== undefined && -days > rule.within_days) return undefined;
      if (rule.older_than_days !== undefined && -days < rule.older_than_days) return undefined;
      const text = fill(labelOf(rule, record), dateTokens(days, today));
      return text === undefined ? undefined : { text, days };
    }
    case "open_item": {
      const due = rule.due ?? "any";
      const items = openItems(getField(record.data, rule.field), rule, today).filter((item) => {
        if (due === "undated") return item.days === undefined;
        if (due === "overdue") return item.days !== undefined && item.days < 0;
        if (due === "upcoming") {
          return (
            item.days !== undefined &&
            item.days >= 0 &&
            (rule.within_days === undefined || item.days <= rule.within_days)
          );
        }
        return true;
      });
      const first = items[0];
      if (!first) return undefined;
      const label = items.length === 1 && rule.label_one ? rule.label_one : labelOf(rule, record);
      const text = fill(label, {
        value: first.label,
        count: String(items.length),
        ...(first.days === undefined ? {} : dateTokens(first.days, today)),
      });
      return text === undefined
        ? undefined
        : { text, ...(first.days === undefined ? {} : { days: first.days }) };
    }
    case "present": {
      const value = getField(record.data, rule.field);
      if (!isPresent(value)) return undefined;
      const days = typeof value === "string" ? daysUntil(value, today, false) : undefined;
      const text = fill(labelOf(rule, record), {
        value: scalarText(value),
        ...(days === undefined ? {} : dateTokens(days, today)),
      });
      return text === undefined ? undefined : { text };
    }
    case "equals": {
      const value = getField(record.data, rule.field);
      if (value !== rule.value) return undefined;
      const text = fill(labelOf(rule, record), { value: scalarText(value) });
      return text === undefined ? undefined : { text };
    }
    case "at_least": {
      const value = getField(record.data, rule.field);
      const n = toFiniteNumber(value);
      if (n === undefined || n < rule.value) return undefined;
      const text = fill(labelOf(rule, record), { value: scalarText(value) });
      return text === undefined ? undefined : { text };
    }
    case "count_at_least": {
      const value = getField(record.data, rule.field);
      if (!Array.isArray(value)) return undefined;
      const where = rule.where;
      const count = where
        ? value.filter(
            (item) => isRecord(item) && Object.hasOwn(item, where.key) && item[where.key] === where.equals,
          ).length
        : value.length;
      if (count < rule.min) return undefined;
      const text = fill(count === 1 && rule.label_one ? rule.label_one : labelOf(rule, record), {
        count: String(count),
      });
      return text === undefined ? undefined : { text };
    }
  }
}

/** A rule's line with its matching context appended ("Birthday Friday · 1 gift idea"), and the fields used. */
function match(rule: SignalRule, record: SignalRecord, today: number, timeZone: string): Matched | undefined {
  const m = matchOne(rule, record, today, timeZone);
  if (!m) return undefined;
  const fields = ruleFields(rule);
  let text = m.text;
  for (const extra of rule.context ?? []) {
    const c = matchOne(extra, record, today, timeZone);
    if (!c) continue;
    text = `${text} · ${c.text}`;
    fields.push(...ruleFields(extra));
  }
  return {
    text,
    tone: rule.tone ?? "neutral",
    ...(rule.icon ? { icon: rule.icon } : {}),
    ...(m.days === undefined ? {} : { days: m.days }),
    fields,
  };
}

type Matched = Signal & { fields: string[]; days?: number };

function signalOf({ fields: _fields, days: _days, ...signal }: Matched): Signal {
  return signal;
}

function zoneOf(clock: SignalClock): string {
  return clock.timeZone ?? "UTC";
}

/** The first `max` (default 1) matching rules, in rule order: a card's signal line. */
export function evaluateSignals(
  rules: readonly SignalRule[],
  record: SignalRecord,
  clock: SignalClock,
  max = 1,
): Signal[] {
  const today = todayNumber(clock);
  const out: Signal[] = [];
  for (const rule of rules) {
    if (out.length >= max) break;
    const m = match(rule, record, today, zoneOf(clock));
    if (m) out.push(signalOf(m));
  }
  return out;
}

/**
 * Every matching rule, but at most one per field (the first in rule order; a rule's context fields
 * count as used): the detail page's "why now" strip. Two rules on the same date never both show,
 * while facts about different fields stand side by side.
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
    if (ruleFields(rule).some((f) => seen.has(f))) continue;
    const m = match(rule, record, today, zoneOf(clock));
    if (!m) continue;
    for (const f of m.fields) seen.add(f);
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
 * Attention groups for a collection (spec 01 `collection.sections`): each record joins the first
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
        const m = match(rule, record, today, zoneOf(clock));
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
 * Home's "Worth a look" across packs: each record's first matching `collection.highlights` rule,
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
      for (const rule of rules) {
        const m = match(rule, record, today, zoneOf(clock));
        if (!m) continue;
        found.push({ record, signal: signalOf(m), days: m.days, i: found.length });
        break;
      }
    }
  }
  return found
    .sort(byUrgency)
    .slice(0, limit)
    .map(({ record, signal }) => ({ record, signal }));
}
