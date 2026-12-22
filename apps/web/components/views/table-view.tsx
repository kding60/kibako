"use client";

import type { TableSpec } from "@core/domain";
import { getField } from "@core/domain/client";
import {
  type ColumnDef,
  createSortedRowModel,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { compareValues } from "@/lib/view-utils/sort";
import { isConnectionsField } from "@/lib/view-utils/topics";
import { Connections } from "./connections";
import { FieldRenderer } from "./fields/field-renderer";
import type { CollectionProps } from "./registry";
import { defaultDetailHref, type ViewRecord } from "./types";

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
type Features = typeof features;

function headerLabel(col: TableSpec["columns"][number]): string {
  if (col.label) return col.label;
  const last = col.field.split(".").at(-1) ?? col.field;
  const text = last.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Edge cues for the sideways scroller, CSS only (scoped here: no shared class needed). Two soft
 * shadows are pinned to the scroller's left and right edges; two patches of page background travel
 * with the content (`local`) and cover a shadow whenever that end of the table is fully in view. So
 * a shadow shows exactly on the side that has more to scroll to, and nothing moves or resizes.
 */
const EDGE_SHADE = "color-mix(in oklab, var(--foreground) 16%, transparent)";
const EDGE_CUES: CSSProperties = {
  backgroundImage: [
    "linear-gradient(to right, var(--background) 35%, transparent)",
    "linear-gradient(to left, var(--background) 35%, transparent)",
    `linear-gradient(to right, ${EDGE_SHADE}, transparent)`,
    `linear-gradient(to left, ${EDGE_SHADE}, transparent)`,
  ].join(", "),
  backgroundPosition: "left center, right center, left center, right center",
  backgroundRepeat: "no-repeat",
  backgroundSize: "2.5rem 100%, 2.5rem 100%, 1rem 100%, 1rem 100%",
  backgroundAttachment: "local, local, scroll, scroll",
};

/** True while the element's content is wider than its box (re-measured when either resizes). */
function useOverflowsX<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, []);
  return [ref, overflows];
}

/** TanStack Table over TableSpec columns: client-side sort on sortable columns, row → detail. */
export function TableView({ records, config, pack, actions, now }: CollectionProps<TableSpec>) {
  // A table wider than the screen (phones) scrolls sideways inside its own box. Only then is the box
  // a labelled, focusable region, so keyboard users can reach it and scroll it with the arrow keys.
  const [scroller, scrolls] = useOverflowsX<HTMLDivElement>();
  const href = actions?.detailHref ?? defaultDetailHref;
  const columns = useMemo<ColumnDef<Features, ViewRecord, unknown>[]>(
    () =>
      config.columns.map((col, index) => ({
        id: col.field,
        header: headerLabel(col),
        // The links column shows and sorts by the connected records' names, not the stored ids.
        accessorFn: (row: ViewRecord) =>
          isConnectionsField(col.field)
            ? row.connections?.map((c) => c.title)
            : getField(row.data, col.field),
        enableSorting: col.sortable === true,
        sortUndefined: "last",
        sortFn: (a, b, id) => compareValues(a.getValue(id), b.getValue(id)),
        cell: ({ row, getValue }) => {
          const content = isConnectionsField(col.field) ? (
            <Connections record={row.original} />
          ) : (
            <FieldRenderer value={getValue()} renderer={col.renderer} display={col} now={now} />
          );
          return index === 0 ? (
            <a
              href={href(row.original)}
              className="font-heading font-medium text-[1.0625rem] leading-snug outline-none hover:underline focus-visible:underline"
            >
              {content ?? row.original.title ?? "Untitled"}
            </a>
          ) : (
            content
          );
        },
      })),
    [config.columns, href, now],
  );

  const table = useTable({
    features,
    columns,
    data: records as ViewRecord[],
    getRowId: (row) => row.id,
    initialState: { sorting: [] as SortingState },
  });

  return (
    <div
      ref={scroller}
      data-scrolls={scrolls || undefined}
      {...(scrolls
        ? {
            role: "region",
            "aria-label": `${pack?.displayName ?? "Records"} table. Scroll sideways for more columns.`,
            tabIndex: 0,
          }
        : {})}
      style={EDGE_CUES}
      className="overflow-x-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{pack?.displayName ?? "Records"}</caption>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="border-foreground/30 border-b">
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                const canSort = header.column.getCanSort();
                const label = String(header.column.columnDef.header ?? header.id);
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    className="h-9 whitespace-nowrap px-3 text-left align-middle font-medium text-muted-foreground text-xs first:pl-0"
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="-mx-1.5 inline-flex h-7 items-center gap-1 rounded-sm px-1.5 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {label}
                        {sorted === "asc" ? (
                          <ArrowUpIcon aria-hidden className="size-3.5" />
                        ) : sorted === "desc" ? (
                          <ArrowDownIcon aria-hidden className="size-3.5" />
                        ) : (
                          <ArrowUpDownIcon aria-hidden className="size-3.5 opacity-40" />
                        )}
                      </button>
                    ) : (
                      label
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              data-record-id={row.original.id}
              onClick={(e) => {
                if (!actions?.onOpen || (e.target as HTMLElement).closest("a,button")) return;
                actions.onOpen(row.original);
              }}
              className={cn(
                "border-rule border-b transition-colors hover:bg-foreground/[0.035]",
                actions?.onOpen && "cursor-pointer",
              )}
            >
              {row.getAllCells().map((cell) => (
                <td
                  key={cell.id}
                  className="min-w-36 max-w-80 px-3 py-3 align-middle first:pl-0 max-sm:[&>span]:flex-nowrap"
                >
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
