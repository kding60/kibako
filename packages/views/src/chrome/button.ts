const base =
  "inline-flex h-10 shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-3 font-medium text-sm shadow-(--shadow-control) transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 sm:h-8 [&_svg]:size-3.5 [&_svg]:shrink-0";

/** One primary button per view; everything else is outline. */
export const buttonClass = {
  primary: `${base} border-transparent bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_16%)]`,
  outline: `${base} border-input bg-card text-foreground hover:border-[color-mix(in_oklch,var(--input),var(--foreground)_35%)] hover:bg-muted`,
  /** Beside those: a choice about the page, not something to do. */
  quiet: `${base} border-transparent bg-transparent text-muted-foreground shadow-none hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6 aria-expanded:text-foreground`,
};
