import { cn } from "@/lib/utils";
import { formatDateValue } from "@/lib/view-utils/dates";
import type { FieldProps } from "./types";

export function DateField({ value, display, now, className }: FieldProps) {
  const formatted = formatDateValue(value, display?.format?.dateStyle ?? "medium", now);
  if (!formatted) return typeof value === "string" && value.trim() !== "" ? <span>{value}</span> : null;
  return (
    <time
      dateTime={formatted.iso}
      title={formatted.title}
      className={cn("tabular", className)}
      suppressHydrationWarning
    >
      {formatted.text}
    </time>
  );
}
