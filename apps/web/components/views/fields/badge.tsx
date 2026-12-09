import { cn } from "@/lib/utils";
import { humanize, toStringList } from "@/lib/view-utils/format";
import type { FieldProps } from "./types";

export function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block h-[1.375rem] min-w-0 max-w-full truncate rounded-sm bg-secondary px-2 align-middle text-secondary-foreground text-xs leading-[1.375rem] first-letter:uppercase",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function BadgeField({ value, className, max }: FieldProps & { max?: number }) {
  const items = toStringList(value);
  if (items.length === 0) return null;
  const shown = max === undefined ? items : items.slice(0, max);
  const rest = items.length - shown.length;
  return (
    <span className={cn("inline-flex min-w-0 max-w-full flex-wrap gap-1.5", className)}>
      {shown.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: values may repeat; order is stable
        <Pill key={`${item}-${i}`}>{humanize(item)}</Pill>
      ))}
      {rest > 0 ? <Pill className="bg-transparent px-0.5 text-muted-foreground">+{rest}</Pill> : null}
    </span>
  );
}
