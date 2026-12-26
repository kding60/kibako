import { cn } from "cn";
import type { ReactNode } from "react";

/** A few choices side by side, one press each, of which one always holds: an ink fill, never the accent. */
export function Segmented<T extends string | number | null>({
  options,
  value,
  onChange,
  className,
  ...named
}: {
  options: readonly { value: T; name: ReactNode; className?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
} & ({ "aria-label": string } | { "aria-labelledby": string })) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: toggle buttons, not fields of a form
    <div
      role="group"
      {...named}
      className={cn("flex rounded-md border border-input bg-card p-[3px]", className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "tabular inline-flex h-10 min-w-9 grow items-baseline justify-center gap-1.5 rounded-sm px-2 text-sm leading-10 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-7 sm:px-2.5 sm:leading-7",
            option.value === value
              ? "bg-foreground font-semibold text-background"
              : "text-muted-foreground hover:text-foreground",
            option.className,
          )}
        >
          {option.name}
        </button>
      ))}
    </div>
  );
}
