// Pure checklist helpers: item normalization, persisted toggles and recipe scaling math.
import { isPlainObject } from "@core/domain/client";

export const SCALE_FACTORS = [0.5, 1, 2, 4] as const;
export type ScaleFactor = (typeof SCALE_FACTORS)[number];

export interface ChecklistItem {
  label: string;
  checked: boolean;
  quantity?: number;
  unit?: string;
  note?: string;
  /** The raw `due_key` value (a "YYYY-MM-DD" date), when the checklist has one. */
  due?: string;
}

export interface ChecklistKeys {
  label_key?: string;
  checked_key?: string;
  quantity_key?: string;
  unit_key?: string;
  due_key?: string;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v : undefined;
}

/** Items from a string[] or object[] field; unusable entries are skipped (never throws). */
export function normalizeChecklist(
  value: unknown,
  keys: ChecklistKeys,
): (ChecklistItem & { index: number })[] {
  if (!Array.isArray(value)) return [];
  const out: (ChecklistItem & { index: number })[] = [];
  value.forEach((raw, index) => {
    if (typeof raw === "string") {
      if (raw.trim() !== "") out.push({ label: raw, checked: false, index });
      return;
    }
    if (!isPlainObject(raw)) return;
    const label = str(keys.label_key ? raw[keys.label_key] : undefined);
    if (label === undefined) return;
    const q = keys.quantity_key ? raw[keys.quantity_key] : undefined;
    out.push({
      index,
      label,
      checked: keys.checked_key ? raw[keys.checked_key] === true : false,
      quantity: typeof q === "number" && Number.isFinite(q) ? q : undefined,
      unit: str(keys.unit_key ? raw[keys.unit_key] : undefined),
      note: str(raw.note),
      ...(keys.due_key && str(raw[keys.due_key]) ? { due: str(raw[keys.due_key]) } : {}),
    });
  });
  return out;
}

/** The whole array with item `index` toggled on `checkedKey` (what patchField receives). */
export function toggleChecked(value: unknown, index: number, checkedKey: string): unknown[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const item = value[index];
  if (!isPlainObject(item)) return undefined;
  return value.map((v, i) => (i === index ? { ...item, [checkedKey]: item[checkedKey] !== true } : v));
}

/** quantity × factor rounded to at most 2 decimals. */
export function scaleQuantity(quantity: number, factor: number): number {
  return Math.round(quantity * factor * 100) / 100;
}

const FRACTIONS: [number, string][] = [
  [0.25, "¼"],
  [1 / 3, "⅓"],
  [0.5, "½"],
  [2 / 3, "⅔"],
  [0.75, "¾"],
];

/** 1.5 → "1½", 0.25 → "¼", 2 → "2", 0.4 → "0.4" (≤ 2 decimals otherwise). */
export function formatQuantity(q: number): string {
  if (!Number.isFinite(q)) return "";
  const whole = Math.trunc(q);
  const frac = q - whole;
  if (frac < 0.005) return String(whole);
  for (const [value, glyph] of FRACTIONS) {
    if (Math.abs(frac - value) < 0.01) return whole === 0 ? glyph : `${whole}${glyph}`;
  }
  return String(Math.round(q * 100) / 100);
}

const DAY_MS = 86_400_000;

/** Days from `today` (a day number) to a "YYYY-MM-DD" due date; undefined for anything else. */
export function dueInDays(due: string | undefined, today: number): number | undefined {
  if (due === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return undefined;
  const ms = Date.parse(`${due}T00:00:00Z`);
  return Number.isNaN(ms) ? undefined : Math.round(ms / DAY_MS) - today;
}

/**
 * A checklist with due dates, in working order: open items by due date (overdue first), open items
 * without one, then the done ones; stored order within each. Indices still point at the stored array.
 */
export function orderByDue<T extends ChecklistItem & { index: number }>(
  items: readonly T[],
  today: number,
): T[] {
  const rank = (item: T): [number, number] => {
    const days = dueInDays(item.due, today);
    if (item.checked) return [2, 0];
    return days === undefined ? [1, 0] : [0, days];
  };
  return [...items].sort((a, b) => {
    const [ra, da] = rank(a);
    const [rb, db] = rank(b);
    return ra - rb || da - db || a.index - b.index;
  });
}
