import type { Arranged, BrowseState, CardSpec, FieldDisplay, Figure, TableSpec } from "@core/vault/view";
import { getField, isArchived, placeInRange } from "@core/vault/view";
import { cn } from "cn";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { type CSSProperties, memo } from "react";
import { ArchivedMark } from "./archived-mark.tsx";
import { ElementList, ElementRenderer } from "./elements.tsx";
import { None, RangeLine } from "./figure.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";
import { subtitleText } from "./utils/card.ts";
import { noteText, valueText } from "./utils/figure.ts";
import { humanize, scalarText, toStringList, unitText } from "./utils/format.ts";

/** What the headings do; without it they only name the columns. */
export interface TableOrder {
  state: Pick<BrowseState, "sort" | "reverse">;
  /** Fields the collection can be ordered by; "" is the name. A true value: the highest come first. */
  sorts: ReadonlyMap<string, boolean>;
  onChange: (next: Pick<BrowseState, "sort" | "reverse">) => void;
}

/**
 * A type's notes as a ruled table: the name, then a column for each figure with where it stands. In a narrow
 * pane every note is a block of its own, its figures side by side under their names.
 */
export function TableView({
  groups,
  config,
  table,
  order,
  ...shared
}: Omit<CollectionProps<CardSpec>, "records"> & {
  groups: Arranged<ViewRecord>[];
  table: TableSpec;
  order?: TableOrder;
}) {
  const { columns } = table;
  const { date } = table;
  const [first] = groups.flatMap((g) => g.records.slice(0, 1));
  const from = date && first && getField(first.data, date.field);
  const sameDay = date && groups.every((g) => g.records.every((r) => getField(r.data, date.field) === from));
  const day = sameDay && first ? valueText(first.data, date) : undefined;
  const hints = columns.filter((c) => c.hint);
  const ranged = columns.flatMap(({ field, range }) => (range ? [{ field, range }] : []));
  const lines = groups.some((g) =>
    g.records.some((r) => ranged.some((c) => placeInRange(r.data, c.field, c.range) !== null)),
  );
  return (
    <div>
      <div className="mb-4 space-y-1 empty:hidden text-muted-foreground text-xs">
        {day ? (
          <p>
            {table.date?.label} {day}
          </p>
        ) : null}
        {/* In a wide pane these stand under the headings. */}
        {hints.length > 0 ? (
          <p className="group-data-compact/shown:hidden md:hidden">
            {hints.map((c) => `${c.label}: ${c.hint}.`).join(" ")}
          </p>
        ) : null}
      </div>
      <table
        className="block w-full text-left"
        style={
          { "--cols": ["minmax(0,1.3fr)", ...columns.map(() => "minmax(0,1fr)")].join(" ") } as CSSProperties
        }
      >
        <thead className="block max-md:hidden">
          <tr className={cn(ROW, "border-foreground/25 border-b pb-2")}>
            <Heading label="Name" field="" order={order} />
            {columns.map((c) => (
              <Heading key={c.field} label={c.label} hint={c.hint} field={c.field} order={order} />
            ))}
          </tr>
        </thead>
        {/* One body: another order moves the rows, where a body for each heading would draw them all anew. */}
        <tbody className="block">
          {groups.flatMap(({ heading, records }, i) => [
            heading === null ? null : (
              <tr key={`:${heading}`} className={cn("block border-rule border-b", i > 0 && "mt-5")}>
                <th colSpan={columns.length + 1} scope="colgroup" className="block pt-4 pb-2 font-normal">
                  <span className="t-section inline-block first-letter:uppercase">{humanize(heading)}</span>
                  <span className="tabular ml-2.5 text-muted-foreground text-sm">{records.length}</span>
                </th>
              </tr>
            ),
            ...records.map((record) => (
              <Row
                key={record.id}
                record={record}
                config={config}
                columns={columns}
                date={day ? undefined : table.date}
                {...shared}
              />
            )),
          ])}
        </tbody>
      </table>
      {lines ? (
        <p className="mt-4 text-muted-foreground text-xs group-data-compact/shown:hidden">
          On a line the dot is the figure, hollow when it is beyond the end, and a tick is what it is measured
          against.
        </p>
      ) : null}
    </div>
  );
}

const ROW = "grid gap-x-7 md:grid-cols-(--cols)";

function Heading({
  label,
  hint,
  field,
  order,
}: {
  label: string;
  hint?: string;
  field: string;
  order?: TableOrder;
}) {
  const highFirst = order?.sorts.get(field);
  const chosen = order?.state.sort === field;
  const down = highFirst !== (order?.state.reverse ?? false);
  const Arrow = down ? ArrowDownIcon : ArrowUpIcon;
  return (
    <th
      scope="col"
      aria-sort={chosen && highFirst !== undefined ? (down ? "descending" : "ascending") : undefined}
      className="block min-w-0 font-normal text-muted-foreground text-sm"
    >
      {order && highFirst !== undefined ? (
        <button
          type="button"
          onClick={() =>
            order.onChange({ sort: field, ...(chosen && !order.state.reverse ? { reverse: true } : {}) })
          }
          className={cn(
            "rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            chosen && "font-semibold text-foreground",
          )}
        >
          {label}
          {chosen ? <Arrow aria-hidden className="ml-1 inline size-3.5 align-[-0.125em]" /> : null}
        </button>
      ) : (
        label
      )}
      {hint ? <span className="block text-xs group-data-compact/shown:hidden">{hint}</span> : null}
    </th>
  );
}

/** One note. Drawn again only when it, its type or the day changes: a page can hold thousands. */
const Row = memo(function Row({
  record,
  config,
  columns,
  date,
  actions,
  now,
  timeZone,
}: Omit<CollectionProps<CardSpec>, "records"> & {
  record: ViewRecord;
  columns: readonly Figure[];
  /** Said in each line only when they differ. */
  date?: FieldDisplay;
}) {
  const day = date && valueText(record.data, date);
  const signal = isArchived(record) ? undefined : config.body.find((el) => el.type === "signal");
  const title = scalarText(getField(record.data, config.header.title)) ?? record.title ?? "Untitled";
  const subtitle = subtitleText(record.data, config.header.subtitle);
  return (
    <tr
      data-record-id={record.id}
      className={cn(
        ROW,
        "kibako-row relative grid-cols-2 gap-y-3 border-rule border-b py-3 transition-colors group-data-compact/shown:py-1.5 hover:bg-foreground/[0.035] sm:grid-cols-3 max-md:group-data-compact/shown:grid-cols-3 group-data-compact/shown:gap-y-1",
      )}
    >
      <th scope="row" className="block min-w-0 font-normal max-md:col-span-full">
        <div className="flex items-start justify-between gap-2">
          <a
            href={actions.detailHref(record)}
            className="t-title rounded-sm text-[1.125rem] outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline"
          >
            {title}
          </a>
          <ElementList
            elements={config.header.right}
            record={record}
            actions={actions}
            now={now}
            timeZone={timeZone}
            className="-mt-0.5 shrink-0"
          />
        </div>

        {subtitle ? (
          <p className="text-muted-foreground text-sm first-letter:uppercase group-data-compact/shown:truncate group-data-compact/shown:text-xs">
            {subtitle}
          </p>
        ) : null}
        <ArchivedMark record={record} />
        {day ? (
          // Only there when the notes differ in it, which close together is as good to know.
          <p className="text-muted-foreground text-xs">
            {date.label} {day}
          </p>
        ) : null}
        {signal ? (
          // The card's line of what waits, without the card's footer round it.
          <div className="mt-1 group-data-compact/shown:hidden [&_li]:font-normal [&_ul]:mx-0 [&_ul]:mt-0 [&_ul]:border-0 [&_ul]:px-0 [&_ul]:pt-0 [&_ul]:text-xs">
            <ElementRenderer
              element={signal}
              record={record}
              actions={actions}
              now={now}
              timeZone={timeZone}
            />
          </div>
        ) : null}
      </th>
      {columns.map((column) => (
        <Cell key={column.field} figure={column} data={record.data} />
      ))}
    </tr>
  );
});

/** A long list would make its line as high as three others; the note has all of it. */
const LISTED = 3;

function Cell({ figure, data }: { figure: Figure; data: Record<string, unknown> }) {
  const list = getField(data, figure.field);
  const items = Array.isArray(list) ? toStringList(list) : [];
  const more = items.length - LISTED;
  const value =
    more > 1 ? `${humanize(items.slice(0, LISTED).join(", "))} and ${more} more` : valueText(data, figure);
  const note = noteText(data, figure.note);
  const words = figure.renderer === undefined;
  return (
    // An empty cell keeps its place in the row, but not in a note's block.
    <td
      className={cn(
        "block min-w-0",
        value === undefined && note === undefined && "max-md:hidden",
        Array.isArray(list) && "max-sm:not-group-data-compact/shown:col-span-full",
      )}
    >
      <span className="block text-muted-foreground text-xs md:hidden">{figure.label}</span>
      <span
        className={cn("block", words ? "text-xs first-letter:uppercase" : "tabular font-medium text-base")}
      >
        {value === undefined ? (
          <None />
        ) : (
          <>
            {value}
            {figure.unit ? unitText(figure.unit) : null}
          </>
        )}
      </span>
      <RangeLine figure={figure} data={data} className="my-1 max-w-44 group-data-compact/shown:hidden" />
      {note ? (
        <span className="tabular block text-muted-foreground text-xs first-letter:uppercase group-data-compact/shown:hidden">
          {note}
        </span>
      ) : null}
    </td>
  );
}
