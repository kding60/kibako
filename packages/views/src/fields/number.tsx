import { cn } from "cn";
import { formatNumber, toFiniteNumber, unitText } from "../utils/format.ts";
import type { FieldProps } from "./types.ts";

export function NumberField({ value, display, className }: FieldProps) {
  const n = toFiniteNumber(value);
  if (n === undefined) return null;
  return (
    <span className={cn("tabular", className)}>
      {formatNumber(n, display?.decimals)}
      {display?.unit ? <span className="text-muted-foreground">{unitText(display.unit)}</span> : null}
    </span>
  );
}
