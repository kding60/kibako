import { cn } from "cn";
import { formatDateValue } from "../utils/dates.ts";
import type { FieldProps } from "./types.ts";

export function DateField({ value, className }: FieldProps) {
  const formatted = formatDateValue(value);
  if (!formatted) return typeof value === "string" && value.trim() !== "" ? <span>{value}</span> : null;
  return (
    <time dateTime={formatted.iso} title={formatted.title} className={cn("tabular", className)}>
      {formatted.text}
    </time>
  );
}
