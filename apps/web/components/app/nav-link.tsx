"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

function NavLinkBody({ active, children }: { active: boolean; children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span
      className={cn(
        "flex w-full items-center gap-3 [&>svg]:opacity-80",
        (active || pending) && "[&>svg]:opacity-100",
        pending && !active && "motion-safe:animate-pulse text-sidebar-accent-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function NavLink({
  href,
  exact,
  children,
  className,
}: {
  href: string;
  exact?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-11 items-center rounded-md px-2.5 text-sidebar-foreground/85 text-sm outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:h-9",
        active && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-(--shadow-card)",
        className,
      )}
    >
      <NavLinkBody active={active}>{children}</NavLinkBody>
    </Link>
  );
}
