import { cn } from "cn";
import { formatNumber, toFiniteNumber } from "../utils/format.ts";
import type { FieldProps } from "./types.ts";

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
