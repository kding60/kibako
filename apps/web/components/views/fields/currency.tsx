import { cn } from "@/lib/utils";
import { formatCurrency, toFiniteNumber } from "@/lib/view-utils/format";
import type { FieldProps } from "./types";

export function CurrencyField({ value, display, className }: FieldProps) {
  const n = toFiniteNumber(value);
  if (n === undefined) return null;
  return <span className={cn("tabular", className)}>{formatCurrency(n, display?.format?.currency)}</span>;
}
