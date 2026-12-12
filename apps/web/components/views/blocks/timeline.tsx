import { getField, todayNumber } from "@core/domain";
import { cn } from "@/lib/utils";
import { dateSortKey, daysBetween, spanText } from "@/lib/view-utils/dates";
import { humanize } from "@/lib/view-utils/format";
import { isPlainObject } from "@/lib/view-utils/objects";
import { relativeDays } from "@/lib/view-utils/signals";
import { DateField } from "../fields/date";
import { ViewIcon } from "../icons";
import { BlockFrame } from "./block-frame";

export interface TimelineBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: {
    title?: string;
    field: string;
    date_key: string;
    title_key: string;
    body_key?: string;
    icons?: Record<string, string>;
    empty?: string;
    cadence?: false;
  };
  data: Record<string, unknown>;
  now?: Date;
  /** The viewer's IANA zone: whose "today" the relative dates count from. UTC when missing. */
  timeZone?: string;
  /** Offered under the timeline when it is empty or has a single entry (e.g. "Log a catch-up"). */
  addEntry?: React.ReactNode;
}

export interface TimelineEntry {
  date: unknown;
  title: string;
  body?: string;
}

/** A stretch with nothing logged at least this long is drawn as a gap ("5 months quiet"). */
export const QUIET_GAP_DAYS = 30;

const DAY_MS = 86_400_000;

/** Entries sorted newest first by date_key; undated entries go last, items without a title are skipped. */
export function timelineEntries(value: unknown, keys: TimelineBlockProps["block"]): TimelineEntry[] {
  if (!Array.isArray(value)) return [];
  const entries = value.flatMap((item) => {
    if (!isPlainObject(item)) return [];
    const title = item[keys.title_key];
    if (typeof title !== "string" || title.trim() === "") return [];
    const body = keys.body_key ? item[keys.body_key] : undefined;
    return [
      {
        date: item[keys.date_key],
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

type Row =
  | { kind: "now"; days: number }
  | { kind: "entry"; entry: TimelineEntry }
  | { kind: "gap"; days: number };

/** Entries with the quiet stretches between them, and "now" on top when the latest is in the past. */
export function timelineRows(entries: readonly TimelineEntry[], now: Date, timeZone?: string): Row[] {
  const rows: Row[] = [];
  const today = todayNumber({ now, timeZone }) * DAY_MS;
  const latest = entries[0] ? dateSortKey(entries[0].date) : undefined;
  if (latest !== undefined && daysBetween(latest, today) >= 1) {
    rows.push({ kind: "now", days: daysBetween(latest, today) });
  }
  entries.forEach((entry, i) => {
    rows.push({ kind: "entry", entry });
    const next = entries[i + 1];
    const a = dateSortKey(entry.date);
    const b = next ? dateSortKey(next.date) : undefined;
    if (a !== undefined && b !== undefined && daysBetween(b, a) >= QUIET_GAP_DAYS) {
      rows.push({ kind: "gap", days: daysBetween(b, a) });
    }
  });
  return rows;
}

/**
 * A real timeline (redesign pass, 2026-12-07): newest first along a rule, each entry a node with its
 * channel's icon, the date and how long ago, the summary beside. Long quiet stretches are drawn as
 * dashed gaps ("5 months quiet"), and "Today" sits on top with the time since the last entry, so
 * the shape of the relationship is visible at a glance. Empty: the block's `empty` sentence and an
 * invitation to add one, instead of nothing.
 */
export function TimelineBlock({ block, data, level, now, timeZone, addEntry }: TimelineBlockProps) {
  const entries = timelineEntries(getField(data, block.field), block);
  if (entries.length === 0) {
    if (!block.empty) return null;
    return (
      <BlockFrame level={level} title={block.title}>
        <div className="max-w-2xl rounded-lg border border-input border-dashed px-5 py-6 sm:px-6">
          <p className="font-heading text-[1.1875rem] italic">{block.empty}</p>
          <p className="mt-1.5 max-w-[52ch] text-muted-foreground">
            When you tell your assistant about a call, a coffee or a message, it is logged here with the date.
            You can also add one yourself.
          </p>
          {addEntry ? <div className="mt-4">{addEntry}</div> : null}
        </div>
      </BlockFrame>
    );
  }
  const at = now ?? new Date();
  // Without a cadence (rewatches), just the entries: no "Today", no gaps, no nudge for the next.
  const cadence = block.cadence !== false;
  const rows = cadence
    ? timelineRows(entries, at, timeZone)
    : entries.map((entry) => ({ kind: "entry" as const, entry }));
  const today = todayNumber({ now: at, timeZone }) * DAY_MS;
  return (
    <BlockFrame level={level} title={block.title}>
      <ol className="relative">
        {rows.map((row, i) => {
          const last = i === rows.length - 1;
          if (row.kind === "now") {
            return (
              <li key="now" className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4 pb-5">
                <span
                  aria-hidden
                  className="absolute top-5 bottom-0 left-[1.0625rem] border-input border-l border-dashed"
                />
                <span
                  aria-hidden
                  className="relative mt-1.5 ml-[0.6875rem] size-3.5 rounded-full border-2 border-input bg-background"
                />
                <p className="text-muted-foreground">
                  <span className="font-semibold text-foreground">Today</span>
                  {", "}
                  {spanText(row.days)} since the last one
                </p>
              </li>
            );
          }
          if (row.kind === "gap") {
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
              <li key={`gap-${i}`} className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4 pb-5">
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-[1.0625rem] border-input border-l border-dashed"
                />
                <span />
                <p className="font-heading text-muted-foreground italic">{spanText(row.days)} quiet</p>
              </li>
            );
          }
          const { entry } = row;
          const icon = entry.body ? block.icons?.[entry.body] : undefined;
          const nextIsGap = rows[i + 1]?.kind === "gap";
          const key = dateSortKey(entry.date);
          return (
            <li
              key={`${String(entry.date)}-${entry.title}`}
              className={cn("relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4", !last && "pb-6")}
            >
              {last ? null : (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-9 bottom-0 left-[1.0625rem] border-l",
                    nextIsGap ? "border-input border-dashed" : "border-foreground/25",
                  )}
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
              <div className="min-w-0 pt-1">
                <p className="flex flex-wrap items-baseline gap-x-2.5 text-sm">
                  <DateField
                    value={entry.date}
                    display={{ format: { dateStyle: "medium" } }}
                    className="font-semibold"
                  />
                  {key !== undefined ? (
                    // Same wording as the strip above ("Last contact on record: 4 months ago").
                    <span className="text-muted-foreground" suppressHydrationWarning>
                      {relativeDays(daysBetween(today, key))}
                    </span>
                  ) : null}
                  {entry.body ? (
                    <span className="text-muted-foreground first-letter:uppercase">
                      {humanize(entry.body)}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 max-w-[60ch] text-base">{entry.title}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {cadence && entries.length === 1 ? (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 border-rule border-t pt-4">
          <p className="max-w-[48ch] text-muted-foreground">
            Only one so far. The next time you talk, tell your assistant and it lands here.
          </p>
          {addEntry}
        </div>
      ) : null}
    </BlockFrame>
  );
}
