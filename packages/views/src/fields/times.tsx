import type { FieldProps } from "./types.ts";

/** How many entries a log has. */
export function TimesField({ value }: FieldProps) {
  return Array.isArray(value) && value.length > 0 ? <span className="tabular">{value.length}×</span> : null;
}
