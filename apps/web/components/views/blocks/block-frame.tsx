import { cn } from "@/lib/utils";

/**
 * Shared block chrome: an optional heading over the content. Level 2 is a serif section heading;
 * level 3 (blocks grouped under a sidebar title such as "Things to remember") is a quiet label.
 */
export function BlockFrame({
  title,
  children,
  className,
  aside,
  level = 2,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  aside?: React.ReactNode;
  level?: 2 | 3;
}) {
  const Heading = level === 3 ? "h3" : "h2";
  return (
    <section className={cn("min-w-0", className)} aria-label={title}>
      {title || aside ? (
        <div className={cn("flex items-center justify-between gap-2", level === 3 ? "mb-2" : "mb-3.5")}>
          {title ? (
            <Heading className={level === 3 ? "font-semibold text-sm" : "t-section"}>{title}</Heading>
          ) : (
            <span />
          )}
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}
