import type { Metadata } from "next";
import { DemoProvider } from "@/components/app/demo";
import { DemoBanner } from "@/components/app/demo-banner";
import { MobileNav } from "@/components/app/mobile-nav";
import { BrandMark, Sidebar } from "@/components/app/sidebar";
import { withTenantBatch } from "@/lib/server/db";
import { loadCountsByPack, loadPackSettings, loadPendingCount } from "@/lib/server/reads";
import { getSessionUser, requireUser } from "@/lib/server/session";
import { unwrap } from "@/lib/view-utils/result";

// Every dashboard page reads the session and tenant data per request.
export const dynamic = "force-dynamic";

/** Demo pages are not content to index (spec 09 D12). */
export async function generateMetadata(): Promise<Metadata> {
  const user = await getSessionUser();
  return user?.readOnly ? { robots: { index: false, follow: false } } : {};
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const [settings, counts, pending] = await withTenantBatch(user.id, () =>
    Promise.all([loadPackSettings(user), loadCountsByPack(user), loadPendingCount(user)]),
  );
  const countMap = unwrap(counts);
  const packs = unwrap(settings).packs.map((p) => ({
    type: p.packType,
    displayName: p.displayName,
    icon: p.icon,
    enabled: p.enabled,
    count: countMap[p.packType] ?? 0,
  }));

  const sidebar = (
    <Sidebar
      packs={packs}
      pendingCount={unwrap(pending)}
      userLabel={user.email || user.name}
      demo={user.readOnly}
    />
  );

  return (
    <DemoProvider readOnly={user.readOnly}>
      <div className="flex min-h-svh flex-col lg:flex-row">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm shadow-(--shadow-card-hover) focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:ring-2 focus-visible:ring-ring"
        >
          Skip to content
        </a>
        <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-sidebar-border border-b bg-sidebar px-4 text-sidebar-foreground lg:hidden">
          <BrandMark />
          <MobileNav>{sidebar}</MobileNav>
        </div>
        <aside className="hidden border-sidebar-border border-r bg-sidebar lg:sticky lg:top-0 lg:block lg:h-svh lg:w-60 lg:shrink-0 lg:overflow-y-auto">
          {sidebar}
        </aside>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          {user.readOnly ? <DemoBanner /> : null}
          <div className="px-4 pt-7 pb-16 sm:px-8 lg:px-12 lg:pt-11 xl:px-16">
            <div className="mx-auto w-full max-w-[70rem]">{children}</div>
          </div>
        </main>
      </div>
    </DemoProvider>
  );
}
