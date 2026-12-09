import { cn } from "@/lib/utils";
import { formatNumber, toFiniteNumber } from "@/lib/view-utils/format";
import type { FieldProps } from "./types";

export function NumberField({ value, display, className }: FieldProps) {
  const n = toFiniteNumber(value);
  if (n === undefined) return null;
  return (
    <span className={cn("tabular", className)}>
      {formatNumber(n)}
      {display?.unit ? <span className="text-muted-foreground"> {display.unit}</span> : null}
    </span>
  );
}
