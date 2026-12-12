import type { CollectionFilter } from "@core/domain";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * "All · Books · Films · Shows · Games" (2026-12-11): plain links (?kind=book), so narrowing works
 * without JS and is shareable, keeping the layout and search. The active item is an ink fill, like
 * the layout switcher.
 */
export function CollectionFilterLinks({
  basePath,
  filter,
  current,
  layout,
  query,
}: {
  basePath: string;
  filter: CollectionFilter;
  current: string | undefined;
  layout?: string;
  query?: string;
}) {
  const key = filterKey(filter);
  const href = (value: string | undefined) => {
    const params = new URLSearchParams();
    if (layout) params.set("layout", layout);
    if (query) params.set("q", query);
    if (value) params.set(key, value);
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const items = [{ value: undefined, label: "All" }, ...filter.options];
  return (
    <nav aria-label={filter.label} className="mb-5 flex flex-wrap gap-1">
      {items.map((o) => {
        const active = o.value === current;
        return (
          <Link
            key={o.value ?? ""}
            href={href(o.value)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-8 items-center rounded-md px-3 text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              active && "bg-foreground/8 font-medium text-foreground",
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The URL parameter for a filter: its field's key ("data.kind" → "kind"). */
export function filterKey(filter: CollectionFilter): string {
  return filter.field.slice("data.".length);
}

/** The requested option when it is one of the filter's own values; anything else means "All". */
export function pickFilterValue(filter: CollectionFilter | undefined, requested: string | undefined) {
  if (!filter || requested === undefined) return undefined;
  return filter.options.some((o) => o.value === requested) ? requested : undefined;
}
