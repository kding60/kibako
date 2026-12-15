import { cn } from "@/lib/utils";
import { SpotIllustration, type SpotIllustrationVariant } from "./spot-illustration";

/**
 * Empty state: a single-weight ink/woodcut spot illustration matching the Kibako box mark, with
 * the next step beside it. One per page at most; never inside a card.
 */
export function EmptyState({
  title,
  illustration = "cards",
  children,
  action,
  className,
}: {
  title: string;
  illustration?: SpotIllustrationVariant;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-col items-start gap-5 py-6 sm:flex-row sm:items-center sm:gap-8", className)}
    >
      <SpotIllustration variant={illustration} className="mx-1" />
      <div className="min-w-0">
        <h2 className="t-section">{title}</h2>
        {children ? <p className="mt-1.5 max-w-[52ch] text-base text-muted-foreground">{children}</p> : null}
        {action ? <div className="mt-4 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
