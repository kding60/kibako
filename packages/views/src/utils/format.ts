// Pure formatting helpers shared by field renderers and blocks. No React, no DOM.
import { formatNumber } from "@core/domain/client";

export { formatNumber, isPresent, scalarText, toFiniteNumber, toStringList } from "@core/domain/client";

/** "in_person" → "in person". Display only; never used to write data. */
export function humanize(value: string): string {
  return value.replaceAll("_", " ");
}

/** Minutes → "25 min", "1 h 30 min", "4 h" (rounded to whole minutes). */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function formatCurrency(value: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
  } catch {
    return `${formatNumber(value)} ${currency}`;
  }
}
