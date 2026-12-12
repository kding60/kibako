import { cn } from "@/lib/utils";
import { toFiniteNumber } from "@/lib/view-utils/format";
import type { FieldProps } from "./types";

/** One star of a rating, filled or faint (also the edit form's star picker). */
export function Star({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={cn("size-3.5", filled ? "text-foreground/75" : "text-foreground/15", className)}
    >
      <path
        d="M8 1.2l1.96 4.1 4.5.56-3.3 3.1.84 4.46L8 11.24l-4 2.18.84-4.46-3.3-3.1 4.5-.56z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RatingField({
  value,
  display,
  className,
  starClassName,
}: FieldProps & { starClassName?: string }) {
  const n = toFiniteNumber(value);
  if (n === undefined) return null;
  const max = Math.min(display?.format?.max ?? 5, 10);
  const filled = Math.max(0, Math.min(max, Math.round(n)));
  return (
    <span
      role="img"
      aria-label={`${filled} out of ${max}`}
      className={cn("inline-flex items-center gap-0.5 align-[-0.125em]", className)}
    >
      {Array.from({ length: max }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed positional stars
        <Star key={i} filled={i < filled} className={starClassName} />
      ))}
    </span>
  );
}
