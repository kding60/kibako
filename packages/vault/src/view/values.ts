// Reading loose values the same way wherever a note is drawn. Pure.

export function isPresent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Strings (or a single string) from a value; other item types are dropped. */
export function toStringList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() === "" ? [] : [value];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) =>
    typeof v === "string" ? (v.trim() === "" ? [] : [v]) : typeof v === "number" ? [String(v)] : [],
  );
}

export function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** With `decimals` always so many digits after the point, else at most two. */
export function formatNumber(value: number, decimals?: number): string {
  let format = formats.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 2,
    });
    formats.set(decimals, format);
  }
  return format.format(value);
}
/** Making one is slow, and a table of thousands of notes needs it tens of thousands of times. */
const formats = new Map<number | undefined, Intl.NumberFormat>();

/** A unit as it follows its number: "610 kcal", but "18%" and "3×". */
export const unitText = (unit: string): string => (/^[%×]/.test(unit) ? unit : `\u00a0${unit}`);

/** Compact scalar text for unknown values (objects render nothing). */
export function scalarText(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number") return Number.isFinite(value) ? formatNumber(value) : undefined;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const list = toStringList(value);
    return list.length > 0 ? list.join(", ") : undefined;
  }
  return undefined;
}
