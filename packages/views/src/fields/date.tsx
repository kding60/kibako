import { cn } from "cn";
import { formatDateValue } from "../utils/dates.ts";
import type { FieldProps } from "./types.ts";

export function DateField({ value, display, now, className }: FieldProps) {
  const formatted = formatDateValue(value, display?.format?.dateStyle ?? "medium", now);
  if (!formatted) return typeof value === "string" && value.trim() !== "" ? <span>{value}</span> : null;
  return (
    <time dateTime={formatted.iso} title={formatted.title} className={cn("tabular", className)}>
      {formatted.text}
    </time>
  );
}
