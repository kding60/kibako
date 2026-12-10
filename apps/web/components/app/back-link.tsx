import { ChevronLeftIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** Shared back link above a page title (record → pack, edit/history → record). */
export function BackLink({
  href,
  children,
  className,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "-my-1 inline-flex min-h-8 items-center gap-1 rounded-sm text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <ChevronLeftIcon aria-hidden className="-ml-1 size-4 shrink-0" />
      {children}
    </Link>
  );
}
