import { getField, isPlainObject } from "@core/vault/view";
import { cn } from "cn";
import { DateField } from "../fields/date.tsx";
import { ViewIcon } from "../icons.tsx";
import { dateSortKey } from "../utils/dates.ts";
import { humanize } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface TimelineBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: {
    title?: string;
    field: string;
    date_key: string;
    title_key: string;
    body_key: string;
    icons: Record<string, string>;
  };
  data: Record<string, unknown>;
}

export interface TimelineEntry {
  date: unknown;
  title: string;
  body?: string;
  /** Its place in the note. */
  index: number;
}

/** Entries sorted newest first by date_key; undated entries go last, items with neither a date nor a title are skipped. */
export function timelineEntries(value: unknown, keys: TimelineBlockProps["block"]): TimelineEntry[] {
  if (!Array.isArray(value)) return [];
  const entries = value.flatMap((item, index) => {
    if (!isPlainObject(item)) return [];
    const given = item[keys.title_key];
    const title = typeof given === "string" ? given.trim() : "";
    if (title === "" && dateSortKey(item[keys.date_key]) === undefined) return [];
    const body = item[keys.body_key];
    return [
      {
        date: item[keys.date_key],
        index,
        title,
        body: typeof body === "string" && body.trim() !== "" ? body : undefined,
      },
    ];
  });
  return entries
    .map((e, i) => ({ e, i, k: dateSortKey(e.date) }))
    .sort((a, b) => {
      if (a.k === undefined && b.k === undefined) return a.i - b.i;
      if (a.k === undefined) return 1;
      if (b.k === undefined) return -1;
      return b.k - a.k || a.i - b.i;
    })
    .map(({ e }) => e);
}

/** What happened when, newest first along a rule. Dates only: how long it has been is not for a page to say. */
export function TimelineBlock({ block, data, level }: TimelineBlockProps) {
  const entries = timelineEntries(getField(data, block.field), block);
  if (entries.length === 0) return null;
  return (
    <BlockFrame level={level} title={block.title}>
      <ol className="relative">
        {entries.map((entry, i) => {
          const last = i === entries.length - 1;
          const icon = entry.body ? block.icons[entry.body] : undefined;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the same thing can happen twice in a day
              key={`${i}-${entry.title}`}
              className={cn(
                "relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4",
                !last && (entry.title ? "pb-6" : "pb-3"),
              )}
            >
              {last ? null : (
                <span
                  aria-hidden
                  className="absolute top-9 bottom-0 left-[1.0625rem] border-foreground/25 border-l"
                />
              )}
              <span
                aria-hidden
                className="relative flex size-9 items-center justify-center rounded-full border border-border bg-card text-primary shadow-(--shadow-card)"
              >
                {icon ? (
                  <ViewIcon name={icon} className="size-4" />
                ) : (
                  <span className="size-2 rounded-full bg-primary" />
                )}
              </span>
              <div className={cn("min-w-0", entry.title ? "pt-1" : "pt-2")}>
                <p
                  data-item={entry.title ? undefined : entry.index}
                  className="flex flex-wrap items-baseline gap-x-2.5 text-sm"
                >
                  <DateField value={entry.date} className="font-semibold" />
                  {entry.body ? (
                    <span className="text-muted-foreground first-letter:uppercase">
                      {humanize(entry.body)}
                    </span>
                  ) : null}
                </p>
                {entry.title ? (
                  <p data-item={entry.index} data-dated="" className="mt-1 max-w-(--measure) text-base">
                    {entry.title}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </BlockFrame>
  );
}
