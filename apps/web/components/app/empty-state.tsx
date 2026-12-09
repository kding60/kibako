import { cn } from "@/lib/utils";

/**
 * Empty state: a blank card on top of a tinted one (the stock of a cover without a photo), as if
 * the first two cards of the box were laid out ready, with the next step beside them. One per page at
 * most; never inside a card.
 */
export function EmptyState({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-col items-start gap-5 py-6 sm:flex-row sm:items-center sm:gap-8", className)}
    >
      <div aria-hidden className="relative mx-2 h-28 w-44 shrink-0">
        <div className="absolute top-1 left-3 h-24 w-40 rotate-[5deg] rounded-md border border-(--tint-6-ink)/15 bg-(--tint-6)" />
        <div className="absolute top-2 left-0 h-24 w-40 -rotate-2 rounded-md border border-border bg-card shadow-(--shadow-card)" />
      </div>
      <div className="min-w-0">
        <h2 className="t-section">{title}</h2>
        {children ? <p className="mt-1.5 max-w-[52ch] text-base text-muted-foreground">{children}</p> : null}
        {action ? <div className="mt-4 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
