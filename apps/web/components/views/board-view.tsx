import type { BoardSpec } from "@core/domain";
import { getField } from "@core/domain/client";
import { humanize } from "@/lib/view-utils/format";
import { CardRenderer } from "./card-renderer";
import type { CollectionProps } from "./registry";
import type { ViewRecord } from "./types";

export const OTHER_COLUMN = "Other";

/** Group records by group_by. Configured columns first (in order), then "Other" for everything else. */
export function groupForBoard<T extends ViewRecord>(
  records: readonly T[],
  spec: Pick<BoardSpec, "group_by" | "columns">,
): { key: string; records: T[] }[] {
  const keyOf = (r: T): string | undefined => {
    const v = getField(r.data, spec.group_by);
    if (typeof v === "string" && v.trim() !== "") return v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    return undefined;
  };
  const configured = spec.columns;
  const groups = new Map<string, T[]>();
  if (configured) for (const c of configured) groups.set(c, []);
  const other: T[] = [];
  for (const r of records) {
    const k = keyOf(r);
    if (k === undefined || (configured && !configured.includes(k))) {
      other.push(r);
      continue;
    }
    const list = groups.get(k) ?? [];
    list.push(r);
    groups.set(k, list);
  }
  const keys = configured ?? [...groups.keys()].sort((a, b) => a.localeCompare(b));
  const out = keys.map((key) => ({ key, records: groups.get(key) ?? [] }));
  if (other.length > 0) out.push({ key: OTHER_COLUMN, records: other });
  return out;
}

export function BoardView({ records, config, actions, now, timeZone }: CollectionProps<BoardSpec>) {
  const columns = groupForBoard(records, config);
  return (
    <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
      {columns.map((col) => (
        <section
          key={col.key}
          aria-label={humanize(col.key)}
          className="flex w-72 shrink-0 snap-start flex-col gap-2 rounded-lg bg-muted/60 p-2"
        >
          <h2 className="flex items-baseline justify-between px-1.5 pt-0.5 font-medium text-sm first-letter:uppercase">
            {humanize(col.key)}
            <span className="tabular text-muted-foreground text-xs">{col.records.length}</span>
          </h2>
          {col.records.map((r) => (
            <CardRenderer
              key={r.id}
              data={r}
              config={config.card}
              actions={actions}
              now={now}
              timeZone={timeZone}
              titleAs="h3"
            />
          ))}
        </section>
      ))}
    </div>
  );
}
