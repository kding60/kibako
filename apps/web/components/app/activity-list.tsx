import type { ActivityItem } from "@core/domain";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { groupByDay } from "@/lib/view-utils/dates";
import { operationPhrase } from "@/lib/view-utils/revisions";
import { fieldLabel } from "@/lib/view-utils/schema-form";
import { ClockTime } from "./clock-time";
import { Provenance } from "./provenance";
import { RelativeTime } from "./relative-time";

export interface ActivityPack {
  displayName: string;
  icon: string;
  /** Top-level field labels from the pack schema (`fieldLabels`); else derived from the key. */
  fieldLabels?: Record<string, string>;
}

function ActivityRow({
  item,
  packs,
  timeZone,
}: {
  item: ActivityItem;
  packs: Record<string, ActivityPack>;
  /** Set under a day heading: the row shows its clock time in this zone instead of its age. */
  timeZone?: string | undefined;
}) {
  const fields = item.operation === "update" ? item.changedFields : [];
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        {/* Hanging indent: a sentence that wraps lines up after the attribution mark, not under it. */}
        <p className="-indent-4 pl-4 leading-snug">
          <Provenance actor={item.actor} detail={item.actorDetail} approvedVia={item.approvedVia} />{" "}
          <span className="text-muted-foreground">
            {operationPhrase(item)}
            {item.operation === "revert" ? " on" : ""}
          </span>{" "}
          <Link
            href={`/records/${item.recordId}`}
            className="rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {item.title}
          </Link>
        </p>
        {fields.length > 0 ? (
          <p className="mt-0.5 truncate pl-4 text-muted-foreground text-xs first-letter:uppercase">
            {fields
              .map((f) => (packs[item.packType]?.fieldLabels?.[f] ?? fieldLabel(f)).toLowerCase())
              .join(", ")}
          </p>
        ) : null}
      </div>
      <span className="hidden w-28 shrink-0 truncate pt-0.5 text-muted-foreground text-xs sm:block">
        {packs[item.packType]?.displayName}
      </span>
      {timeZone ? (
        <ClockTime
          value={item.createdAt}
          timeZone={timeZone}
          className="tabular w-[4.5rem] shrink-0 whitespace-nowrap pt-0.5 text-right text-muted-foreground text-xs"
        />
      ) : (
        <RelativeTime
          value={item.createdAt}
          className="tabular w-24 shrink-0 whitespace-nowrap pt-0.5 text-right text-muted-foreground text-xs"
        />
      )}
    </li>
  );
}

/**
 * Who changed what. Flat (Home: the latest few, each with its age) or `byDay` (the Activity page):
 * a ledger with the day in the left column and that day's changes beside it, so a long list can be
 * scanned by date. Under a day heading every row, today's included, shows its clock time. Days and
 * times are both in `timeZone` (the viewer's, from the `tz` cookie), so they always agree.
 */
export function ActivityList({
  items,
  packs,
  byDay,
  timeZone = "UTC",
  now,
  className,
}: {
  items: ActivityItem[];
  packs: Record<string, ActivityPack>;
  byDay?: boolean;
  /** The viewer's IANA zone for `byDay` (headings and clock times). */
  timeZone?: string;
  now?: Date;
  className?: string;
}) {
  if (items.length === 0) {
    return (
      <p className="py-3 text-muted-foreground">
        Nothing yet. When your assistant saves something, or you edit a record, it shows up here.
      </p>
    );
  }
  if (!byDay) {
    return (
      <ol className={cn("divide-y divide-rule", className)}>
        {items.map((item) => (
          <ActivityRow key={item.id} item={item} packs={packs} />
        ))}
      </ol>
    );
  }
  return (
    <div className={cn("-mt-8", className)}>
      {groupByDay(items, now, timeZone).map((group) => (
        <section
          key={group.iso}
          aria-labelledby={`day-${group.iso}`}
          className="grid grid-cols-[minmax(0,1fr)] gap-x-10 border-rule border-b pt-4 pb-1 lg:grid-cols-[13rem_minmax(0,1fr)] lg:py-1.5 xl:grid-cols-[16rem_minmax(0,1fr)]"
        >
          <h2 id={`day-${group.iso}`} className="font-semibold lg:pt-3">
            <time dateTime={group.iso}>{group.label}</time>
          </h2>
          <ol className="divide-y divide-rule">
            {group.items.map((item) => (
              <ActivityRow key={item.id} item={item} packs={packs} timeZone={timeZone} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
