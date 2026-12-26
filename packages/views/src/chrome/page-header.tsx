/**
 * The one page header: serif title, an optional one-line description, actions on the right, and a hairline rule that every page shares.
 */
export function PageHeader({
  title,
  description,
  back,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** A link back to the parent, above the title (the page a folder belongs to). */
  back?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-6 border-rule border-b pb-4">
      {back ? <div className="mb-3 text-muted-foreground text-sm">{back}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-4 sm:gap-x-6">
        <div className="min-w-0">
          <h1 className="t-page">{title}</h1>
          {description ? <p className="t-lead mt-1 max-w-[46rem]">{description}</p> : null}
        </div>
        {children ? <div className="flex flex-wrap items-center gap-1 sm:gap-2">{children}</div> : null}
      </div>
    </header>
  );
}
