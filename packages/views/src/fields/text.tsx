import { cn } from "cn";
import { formatDateValue } from "../utils/dates.ts";
import { scalarText } from "../utils/format.ts";
import type { FieldProps } from "./types.ts";

export function TextField({ value, display, className }: FieldProps) {
  const text = scalarText(value);
  if (text === undefined) return null;
  return (
    <span className={cn("break-words", className)}>
      {/* Words that are a day and nothing else read like every other day. */}
      {(/^\d{4}-\d{2}-\d{2}$/.test(text) && formatDateValue(text)?.text) || text}
      {display?.unit ? <span className="text-muted-foreground"> {display.unit}</span> : null}
    </span>
  );
}
