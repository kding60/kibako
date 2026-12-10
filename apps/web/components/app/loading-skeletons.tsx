function SkeletonShell({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" aria-busy="true" className="motion-safe:animate-pulse">
      <span className="sr-only">Loading…</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

function HeaderSkeleton({ withBack = false }: { withBack?: boolean }) {
  return (
    <div className="mb-8 border-rule border-b pb-5">
      {withBack ? <div className="mb-3 h-4 w-24 rounded-sm bg-foreground/6" /> : null}
      <div className="h-10 w-56 max-w-full rounded-md bg-foreground/8 lg:h-11" />
      <div className="mt-3.5 h-4 w-96 max-w-full rounded-sm bg-foreground/6" />
    </div>
  );
}

/** Default dashboard skeleton: page header + ruled list rows (Home, Activity, Settings). */
export function DashboardSkeleton() {
  return (
    <SkeletonShell>
      <HeaderSkeleton />
      <div className="divide-y divide-rule">
        {["w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/5"].map((width, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
          <div key={i} className="flex items-center justify-between gap-6 py-4">
            <div className={`h-4 rounded-sm bg-foreground/6 ${width}`} />
            <div className="h-3 w-16 shrink-0 rounded-sm bg-foreground/5" />
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}

/** Pack collection skeleton: header + search/layout toolbar + card grid. */
export function PackSkeleton() {
  return (
    <SkeletonShell>
      <HeaderSkeleton />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="h-9 w-full rounded-md bg-foreground/6 sm:w-72" />
        <div className="flex items-center gap-2 max-sm:w-full sm:ml-auto">
          <div className="h-9 w-36 rounded-md bg-foreground/6" />
          <div className="h-9 w-28 rounded-md bg-foreground/5" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="overflow-hidden rounded-xl border border-border/70 bg-card/60">
            <div className="aspect-3/2 bg-foreground/6" />
            <div className="space-y-2.5 p-4">
              <div className="h-4 w-3/4 rounded-sm bg-foreground/8" />
              <div className="h-3.5 w-1/2 rounded-sm bg-foreground/5" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}

/** Inbox review desk skeleton: header + queue column + review card. */
export function InboxSkeleton() {
  return (
    <SkeletonShell>
      <HeaderSkeleton />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-12 lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]">
        <div className="space-y-2 max-lg:order-last">
          <div className="mb-3 h-4 w-20 rounded-sm bg-foreground/6" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-lg bg-foreground/5" />
          ))}
        </div>
        <div className="rounded-xl border border-border/70 bg-card/60 p-6 sm:p-8">
          <div className="mb-5 flex items-center justify-between border-rule border-b pb-3">
            <div className="h-4 w-28 rounded-sm bg-foreground/6" />
            <div className="h-4 w-20 rounded-sm bg-foreground/5" />
          </div>
          <div className="h-9 w-2/3 rounded-md bg-foreground/8" />
          <div className="mt-3 h-4 w-1/2 rounded-sm bg-foreground/5" />
          <div className="mt-8 space-y-4">
            <div className="h-4 w-full rounded-sm bg-foreground/6" />
            <div className="h-4 w-5/6 rounded-sm bg-foreground/6" />
            <div className="h-4 w-2/3 rounded-sm bg-foreground/5" />
          </div>
        </div>
      </div>
    </SkeletonShell>
  );
}

/** Record detail / edit / history skeleton: back link + header + two-column body. */
export function RecordSkeleton() {
  return (
    <SkeletonShell>
      <HeaderSkeleton withBack />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-4">
          <div className="h-4 w-full rounded-sm bg-foreground/6" />
          <div className="h-4 w-11/12 rounded-sm bg-foreground/6" />
          <div className="h-4 w-4/5 rounded-sm bg-foreground/6" />
          <div className="h-4 w-2/3 rounded-sm bg-foreground/5" />
        </div>
        <div className="space-y-3">
          <div className="h-4 w-24 rounded-sm bg-foreground/7" />
          <div className="h-4 w-3/4 rounded-sm bg-foreground/5" />
          <div className="h-4 w-1/2 rounded-sm bg-foreground/5" />
        </div>
      </div>
    </SkeletonShell>
  );
}
