/**
 * Shown inside the shell while a page's data loads (every dashboard page reads per request). It
 * keeps the page header's shape (title, lead, rule) so the layout does not jump when content lands.
 */
export default function DashboardLoading() {
  return (
    <div role="status" aria-busy="true" className="motion-safe:animate-pulse">
      <span className="sr-only">Loading…</span>
      <div aria-hidden>
        <div className="mb-8 border-rule border-b pb-5">
          <div className="h-10 w-56 max-w-full rounded-md bg-foreground/8 lg:h-11" />
          <div className="mt-3.5 h-4 w-96 max-w-full rounded-sm bg-foreground/6" />
        </div>
        <div className="divide-y divide-rule">
          {["w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/5"].map((width, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
            <div key={i} className="flex items-center justify-between gap-6 py-4">
              <div className={`h-4 rounded-sm bg-foreground/6 ${width}`} />
              <div className="h-3 w-16 shrink-0 rounded-sm bg-foreground/5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
