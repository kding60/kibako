import {
  CalendarDaysIcon,
  KanbanIcon,
  LayoutGridIcon,
  ListTreeIcon,
  type LucideIcon,
  TableIcon,
} from "lucide-react";
import Link from "next/link";
import type { Layout } from "@/components/views/registry";
import { cn } from "@/lib/utils";

const META: Record<Layout, { label: string; Icon: LucideIcon }> = {
  cards: { label: "Cards", Icon: LayoutGridIcon },
  topics: { label: "Topics", Icon: ListTreeIcon },
  table: { label: "Table", Icon: TableIcon },
  board: { label: "Board", Icon: KanbanIcon },
  timeline: { label: "Timeline", Icon: CalendarDaysIcon },
};

/** Plain links (?layout=…) so switching works without JS and is shareable. */
export function LayoutSwitcher({
  basePath,
  layouts,
  current,
  query,
  keep,
}: {
  basePath: string;
  layouts: Layout[];
  current: Layout;
  query?: string;
  /** Other parameters switching keeps, e.g. a collection filter `{ kind: "book" }`. */
  keep?: Record<string, string>;
}) {
  if (layouts.length < 2) return null;
  return (
    <nav
      aria-label="Layout"
      className="flex rounded-md border border-input bg-card p-[3px] shadow-(--shadow-control)"
    >
      {layouts.map((l) => {
        const { label, Icon } = META[l];
        const params = new URLSearchParams({ layout: l });
        if (query) params.set("q", query);
        for (const [name, value] of Object.entries(keep ?? {})) params.set(name, value);
        return (
          <Link
            key={l}
            href={`${basePath}?${params.toString()}`}
            aria-current={l === current ? "page" : undefined}
            className={cn(
              "flex h-[2.125rem] items-center gap-1.5 rounded-sm px-2.5 text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:h-[1.625rem]",
              l === current && "bg-foreground/8 font-medium text-foreground",
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
