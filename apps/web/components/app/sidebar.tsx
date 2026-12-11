import { ActivityIcon, HomeIcon, InboxIcon, LogOutIcon, SettingsIcon } from "lucide-react";
import { signOutAction } from "@/lib/actions/auth";
import { exitDemoAction } from "@/lib/actions/demo";
import { BrandMark } from "./brand-mark";
import { NavLink } from "./nav-link";
import { PackIcon } from "./pack-icon";
import { ThemeToggle } from "./theme-toggle";

export interface SidebarPack {
  type: string;
  displayName: string;
  icon: string;
  count: number;
  enabled: boolean;
}

/**
 * The rail: the kraft divider of the box, a step darker than the page (recessed in dark). Every class
 * here uses the `sidebar-*` / `rail-muted` tokens, which are tuned for that surface (never
 * `muted-foreground`). Rendered in the desktop aside and in the mobile menu sheet.
 */
export function Sidebar({
  packs,
  pendingCount,
  userLabel,
  demo = false,
}: {
  packs: SidebarPack[];
  pendingCount: number;
  userLabel: string;
  /** A public-demo session (spec 09): "Sign out" reads "Exit demo". */
  demo?: boolean;
}) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col px-3 pt-5 pb-3 text-sidebar-foreground">
      <div className="px-2.5 pb-6">
        <BrandMark />
      </div>
      <div className="flex flex-col gap-px">
        <NavLink href="/" exact>
          <HomeIcon aria-hidden className="size-4" />
          Home
        </NavLink>
        <NavLink href="/suggestions">
          <InboxIcon aria-hidden className="size-4" />
          <span className="flex-1">Suggestions</span>
          {pendingCount > 0 ? (
            <span className="tabular min-w-5 rounded-full bg-pending px-1.5 text-center font-semibold text-[0.75rem] text-pending-ink leading-5">
              {pendingCount}
              <span className="sr-only"> waiting for review</span>
            </span>
          ) : null}
        </NavLink>
        <NavLink href="/activity">
          <ActivityIcon aria-hidden className="size-4" />
          Activity
        </NavLink>
      </div>
      <div className="mt-7 flex flex-col gap-px">
        <h2 className="px-2.5 pb-1.5 font-medium text-rail-muted text-xs">Packs</h2>
        {packs.map((p) => (
          <NavLink key={p.type} href={`/packs/${p.type}`} className={p.enabled ? undefined : "opacity-60"}>
            <PackIcon name={p.icon} className="size-4" />
            <span className="flex-1 truncate">{p.displayName}</span>
            <span className="tabular text-rail-muted text-xs">{p.count}</span>
          </NavLink>
        ))}
      </div>
      <div className="mt-auto flex flex-col gap-px pt-6">
        <NavLink href="/settings">
          <SettingsIcon aria-hidden className="size-4" />
          Settings
        </NavLink>
        <form action={demo ? exitDemoAction : signOutAction}>
          <button
            type="submit"
            className="flex h-11 w-full items-center gap-3 rounded-md px-2.5 text-sidebar-foreground/85 text-sm outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:h-9"
          >
            <LogOutIcon aria-hidden className="size-4 opacity-80" />
            {demo ? "Exit demo" : "Sign out"}
          </button>
        </form>
        <div className="mt-3 flex items-center justify-between gap-2 border-sidebar-border border-t px-2.5 pt-3">
          <span className="truncate text-rail-muted text-xs" title={userLabel}>
            {userLabel}
          </span>
          <ThemeToggle />
        </div>
      </div>
    </nav>
  );
}

export { BrandMark };
