import { cn } from "@/lib/utils";
import { scalarText } from "@/lib/view-utils/format";
import type { FieldProps } from "./types";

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
