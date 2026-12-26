import { cn } from "cn";
import { CheckIcon } from "lucide-react";

/** The box drawn for a checkbox, which is there for the keyboard and screen readers right before it (`peer sr-only`). */
export function CheckBox({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-sm border border-input bg-card peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
        checked && "border-primary bg-primary text-primary-foreground",
        className,
      )}
    >
      {checked ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
    </span>
  );
}
