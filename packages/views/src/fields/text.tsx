import { cn } from "cn";
import { scalarText } from "../utils/format.ts";
import type { FieldProps } from "./types.ts";

export function TextField({ value, display, className }: FieldProps) {
  const text = scalarText(value);
  if (text === undefined) return null;
  return (
    <span className={cn("break-words", className)}>
      {text}
      {display?.unit ? <span className="text-muted-foreground"> {display.unit}</span> : null}
    </span>
  );
}
