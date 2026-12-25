import type { Arranged, CardSpec, SectionsSpec } from "@core/vault/view";
import { getField, groupBySignals, isArchived } from "@core/vault/view";
import { cn } from "cn";
import { memo, useId } from "react";
import { ArchivedMark } from "./archived-mark.tsx";
import { CardRenderer } from "./card-renderer.tsx";
import { TALL_GRID } from "./cards-view.tsx";
import { ElementList, ElementRenderer } from "./elements.tsx";
import { RecordMark } from "./record-mark.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";
import { subtitleText } from "./utils/card.ts";
import { humanize, scalarText } from "./utils/format.ts";

function titleOf(record: ViewRecord, config: CardSpec): string {
  return scalarText(getField(record.data, config.header.title)) ?? record.title ?? "Untitled";
}

/** The index letter of a title: accents dropped ("É" → "E"), anything but a letter → "#". */
export function indexLetter(title: string): string {
  const first = Array.from(title.trim().normalize("NFD").replace(/\p{M}/gu, ""))[0] ?? "";
  return /\p{L}/u.test(first) ? first.toLocaleUpperCase("en-US") : "#";
}

/** Records A–Z by title, grouped under their index letter ("#" first). */
export function byLetter<T>(
  items: readonly T[],
  title: (item: T) => string,
): { letter: string; items: T[] }[] {
  const sorted = [...items].sort((a, b) =>
    title(a).localeCompare(title(b), "en", { sensitivity: "base", numeric: true }),
  );
  const groups: { letter: string; items: T[] }[] = [];
  for (const item of sorted) {
    const letter = indexLetter(title(item));
    const last = groups.at(-1);
    if (last?.letter === letter) last.items.push(item);
    else groups.push({ letter, items: [item] });
  }
  return groups.sort((a, b) => (a.letter === "#" ? -1 : b.letter === "#" ? 1 : 0));
}

/**
 * Notes grouped by attention: each group (people: "Things I said I'd do") lists its records most urgent
 * first, a line each with the reason; then the rest section lists everyone A–Z as a compact index, with
 * kraft letter tabs (the rail's divider) when `letters` is set. With `rest.layout: "cards"` both are cards.
 */
export function SectionedCardsView({
  records,
  config,
  sections,
  groups: given,
  actions,
  now,
  timeZone,
}: CollectionProps<CardSpec> & {
  sections: SectionsSpec;
  /** The rest section in an order of the person's choosing, instead of A to Z. */
  groups?: Arranged<ViewRecord>[];
}) {
  const id = useId();
  // What was put away asks for nothing any more.
  const active = records.filter((r) => !isArchived(r));
  const groups = groupBySignals(sections.groups, active, { now, timeZone }).filter((g) => g.items.length > 0);
  // `rest.layout: "cards"`: only what no group holds, in the collection's own order.
  const grouped = new Set(groups.flatMap((g) => g.items.map((i) => i.record)));
  const restCards = sections.rest.layout === "cards" ? records.filter((r) => !grouped.has(r)) : undefined;
  const letters = sections.rest.letters
    ? byLetter(records, (r) => titleOf(r, config))
    : [
        {
          letter: "",
          items: [...records].sort((a, b) => titleOf(a, config).localeCompare(titleOf(b, config), "en")),
        },
      ];

  return (
    <div className="flex flex-col gap-12">
      {groups.length > 0 ? (
        <div className="flex flex-col gap-10">
          {groups.map((group, gi) => (
            <section key={group.title} aria-labelledby={`${id}-${gi}`} className="min-w-0">
              <h2
                id={`${id}-${gi}`}
                className={cn("t-section flex items-baseline gap-2.5", restCards ? "mb-3.5" : "mb-1.5")}
              >
                {group.title}
                <span className="tabular font-normal font-sans text-muted-foreground text-sm">
                  {group.items.length}
                </span>
              </h2>
              {restCards ? (
                <div
                  className={cn(
                    "grid",
                    config.cover?.tall
                      ? TALL_GRID
                      : "grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4",
                  )}
                >
                  {group.items.map(({ record }) => (
                    <CardRenderer
                      key={record.id}
                      data={record}
                      config={config}
                      actions={actions}
                      now={now}
                      timeZone={timeZone}
                      titleAs="h3"
                    />
                  ))}
                </div>
              ) : (
                <ul className="grid gap-x-10 md:grid-cols-2 xl:grid-cols-3">
                  {group.items.map(({ record }) => (
                    <IndexRow
                      key={record.id}
                      record={record}
                      says="why"
                      config={config}
                      actions={actions}
                      now={now}
                      timeZone={timeZone}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      ) : null}

      {restCards?.length === 0 ? null : (
        <section aria-labelledby={`${id}-rest`} className="min-w-0">
          <h2 id={`${id}-rest`} className="t-section mb-5 flex items-baseline gap-2.5">
            {sections.rest.title}
            <span className="tabular font-normal font-sans text-muted-foreground text-sm">
              {(restCards ?? records).length}
            </span>
          </h2>
          {restCards ? (
            <div
              className={cn(
                "grid",
                config.cover?.tall
                  ? TALL_GRID
                  : "grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4",
              )}
            >
              {restCards.map((record) => (
                <CardRenderer
                  key={record.id}
                  data={record}
                  config={config}
                  actions={actions}
                  now={now}
                  timeZone={timeZone}
                  titleAs="h3"
                />
              ))}
            </div>
          ) : given ? (
            // A group is as wide as its notes need, so those with one or two share a line.
            <div className="grid gap-x-10 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
              {given.map(({ heading, records: under }) => (
                <section
                  key={heading ?? ""}
                  aria-label={heading ?? undefined}
                  className={cn(
                    "flex min-w-0 flex-col",
                    under.length > 1 && "md:col-span-2",
                    under.length > 2 && "xl:col-span-3",
                  )}
                >
                  {heading ? <Tab>{humanize(heading)}</Tab> : null}
                  {/* Across, then down: the next in order is beside, not at the foot of a long column. */}
                  <ul
                    className={cn(
                      "grid flex-1 gap-x-10",
                      under.length > 1 && "md:grid-cols-2",
                      under.length > 2 && "xl:grid-cols-3",
                    )}
                  >
                    {under.map((record) => (
                      <IndexRow
                        key={record.id}
                        record={record}
                        under={heading}
                        says={grouped.has(record) ? "what" : "both"}
                        config={config}
                        actions={actions}
                        now={now}
                        timeZone={timeZone}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <div className="gap-x-10 md:columns-2 xl:columns-3">
              {letters.map(({ letter, items }) => (
                <section
                  key={letter || "all"}
                  aria-label={letter ? `${letter}` : undefined}
                  className="mb-7 break-inside-avoid"
                >
                  {letter ? <Tab>{letter}</Tab> : null}
                  <ul>
                    {items.map((record) => (
                      <IndexRow
                        key={record.id}
                        record={record}
                        says={grouped.has(record) ? "what" : "both"}
                        config={config}
                        actions={actions}
                        now={now}
                        timeZone={timeZone}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** The box's kraft divider: a tab with the letter, or the value notes share, standing on the rule. */
function Tab({ children }: { children: string }) {
  return (
    <h3 className="flex items-end border-foreground/25 border-b">
      <span className="inline-flex h-7 min-w-9 items-center justify-center rounded-t-md border border-sidebar-border border-b-0 bg-sidebar px-2.5 font-heading dark:border-border dark:bg-secondary font-medium text-[1.0625rem] text-sidebar-foreground">
        <span className="inline-block first-letter:uppercase">{children}</span>
      </span>
    </h3>
  );
}

/** One line of a list. Drawn again only when its note, its type or the day changes. */
const IndexRow = memo(function IndexRow({
  record,
  under = null,
  says,
  config,
  actions,
  now,
  timeZone,
}: Omit<CollectionProps<CardSpec>, "records"> & {
  record: ViewRecord;
  /** The heading it stands under, which it need not say again. */
  under?: string | null;
  /** Under the title: what it is, why it matters now, or both. A reason given above is not given again. */
  says: "what" | "why" | "both";
}) {
  const parts = subtitleText(record.data, config.header.subtitle);
  const subtitle = parts === under ? undefined : parts;
  const signal =
    says === "what" || isArchived(record) ? undefined : config.body.find((el) => el.type === "signal");
  const facts = says === "why" ? undefined : config.body.find((el) => el.type === "facts");
  const practice = config.body.find((el) => el.type === "practice");
  return (
    <li
      data-record-id={record.id}
      className="group/row relative flex items-center gap-3 border-rule border-b py-3"
    >
      <RecordMark cards={config} record={record} size="sm" />
      <div className="min-w-0 flex-1">
        <a
          href={actions.detailHref(record)}
          className="t-title rounded-sm text-[1.125rem] outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline"
        >
          {titleOf(record, config)}
        </a>
        {subtitle && says !== "why" ? (
          <p className="truncate text-muted-foreground text-sm first-letter:uppercase">{subtitle}</p>
        ) : facts ? (
          <div className="text-muted-foreground [&_ul]:text-sm">
            <ElementRenderer
              element={facts}
              record={record}
              actions={actions}
              now={now}
              timeZone={timeZone}
            />
          </div>
        ) : null}
        <ArchivedMark record={record} className="mt-0.5" />
        {signal ? (
          <div
            className={cn(
              "mt-0.5",
              // The card's signal line, without its card footer chrome.
              "[&_ul]:mx-0 [&_ul]:mt-0 [&_ul]:border-0 [&_ul]:px-0 [&_ul]:pt-0 [&_li]:font-normal",
              says === "both" && "[&_ul]:text-xs",
            )}
          >
            <ElementRenderer
              element={signal}
              record={record}
              actions={actions}
              now={now}
              timeZone={timeZone}
            />
          </div>
        ) : null}
      </div>
      <ElementList
        elements={config.header.right}
        record={record}
        actions={actions}
        now={now}
        timeZone={timeZone}
        className="-mx-1.5 shrink-0"
      />
      {practice ? (
        <ElementRenderer element={practice} record={record} actions={actions} now={now} timeZone={timeZone} />
      ) : null}
    </li>
  );
});
