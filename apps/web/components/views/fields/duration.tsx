import { cn } from "@/lib/utils";
import { formatDuration, toFiniteNumber } from "@/lib/view-utils/format";
import type { FieldProps } from "./types";

/** Minutes as "25 min" / "1 h 30 min"; the view's `unit` is ignored (the format carries it). */
export function DurationField({ value, className }: FieldProps) {
  const n = toFiniteNumber(value);
  if (n === undefined) return null;
  return <span className={cn("tabular", className)}>{formatDuration(n)}</span>;
}
