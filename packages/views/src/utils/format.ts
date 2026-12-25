// Pure formatting helpers shared by field renderers and blocks. No React, no DOM.
export {
  formatNumber,
  isPresent,
  scalarText,
  toFiniteNumber,
  toStringList,
  unitText,
} from "@core/vault/view";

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
