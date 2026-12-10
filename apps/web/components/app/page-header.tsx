/**
 * The one page header: serif title (with an optional record count beside it), a one-line
 * description, actions on the right, and a hairline rule that every page shares.
 */
export function PageHeader({
  title,
  count,
  countLabel,
  description,
  back,
  children,
}: {
  title: React.ReactNode;
  /** Shown small beside the title ("Recipes 5"). */
  count?: number;
  /** Screen-reader noun for `count` (defaults to "record" / "records"). */
  countLabel?: string;
  description?: React.ReactNode;
  /** A link back to the parent, above the title (e.g. the record a history belongs to). */
  back?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const noun = countLabel ?? (count === 1 ? "record" : "records");
  return (
    <header className="mb-8 border-rule border-b pb-5">
      {back ? <div className="mb-3 text-muted-foreground text-sm">{back}</div> : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="t-page">
            {title}
            {count !== undefined ? (
              <span className="tabular ml-3 font-normal font-sans text-lg text-muted-foreground tracking-normal">
                <span className="sr-only">(</span>
                {count}
                <span className="sr-only"> {noun})</span>
              </span>
            ) : null}
          </h1>
          {description ? <p className="t-lead mt-2 max-w-[46rem]">{description}</p> : null}
        </div>
        {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
    </header>
  );
}
