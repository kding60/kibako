import type { TimelineSpec } from "@core/domain";
import { getField } from "@core/domain/client";
import { scalarText } from "@/lib/view-utils/format";
import { sortRecords } from "@/lib/view-utils/sort";
import { DateField } from "./fields/date";
import type { CollectionProps } from "./registry";
import { defaultDetailHref } from "./types";

/** Records sorted by date_field, newest first; undated records last. */
export function TimelineView({ records, config, actions, now }: CollectionProps<TimelineSpec>) {
  const sorted = sortRecords(records, { field: config.date_field, dir: "desc" });
  const href = actions?.detailHref ?? defaultDetailHref;
  return (
    <ol className="max-w-3xl">
      {sorted.map((r) => {
        const title = scalarText(getField(r.data, config.title_field)) ?? r.title ?? "Untitled";
        const body = config.body_field ? scalarText(getField(r.data, config.body_field)) : undefined;
        return (
          <li
            key={r.id}
            className="grid grid-cols-[7.5rem_1fr] gap-4 border-border border-b py-3 last:border-0"
          >
            <div className="pt-0.5 text-muted-foreground text-sm">
              <DateField
                value={getField(r.data, config.date_field)}
                display={{ format: { dateStyle: "medium" } }}
                now={now}
              />
            </div>
            <div className="min-w-0">
              <a href={href(r)} className="font-heading text-lg hover:underline">
                {title}
              </a>
              {body ? <p className="line-clamp-2 text-muted-foreground text-sm">{body}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
