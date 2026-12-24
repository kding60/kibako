import { cn } from "cn";
import { formatCurrency, toFiniteNumber } from "../utils/format.ts";
import type { FieldProps } from "./types.ts";

export function CurrencyField({ value, display, className }: FieldProps) {
  const n = toFiniteNumber(value);
  if (n === undefined) return null;
  return <span className={cn("tabular", className)}>{formatCurrency(n, display?.format?.currency)}</span>;
}
