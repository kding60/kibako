import type { Arranged, CardSpec, SectionsSpec } from "@core/vault/view";
import { firstSignal, getField, groupBySignals, isArchived } from "@core/vault/view";
import { cn } from "cn";
import { memo, useId } from "react";
import { ArchivedMark } from "./archived-mark.tsx";
import { CardRenderer } from "./card-renderer.tsx";
import { gridOf } from "./cards-view.tsx";
import { ElementList, ElementRenderer } from "./elements.tsx";
import { RecordMark } from "./record-mark.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";
import { subtitleParts } from "./utils/card.ts";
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
 * first, a line each with the reason; then come the ticked ones of `first`; then the rest section lists
 * everyone A–Z as a compact index, with the letters in its margin when `letters` is set. With
 * `rest.layout: "cards"` the groups and the rest are cards.
 */
export function SectionedCardsView({
  records,
  config,
  firstConfig = config,
  sections,
  groups: given,
  actions,
  now,
  timeZone,
}: CollectionProps<CardSpec> & {
  /** The lines of `first`, which have none of the headings of `groups` to say something for them. */
  firstConfig?: CardSpec;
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
  const { first } = sections;
  const ticked = first ? active.filter((r) => getField(r.data, first.field) === true) : [];
  // When they are all there is, such as after choosing only those, the list itself is enough.
  const leading = ticked.length < records.length ? ticked : [];
  const above = groups.length > 0 || leading.length > 0;
  /** Those whose reason is said above the list. */
  const told = new Set([...grouped, ...leading]);
  const byName = (a: ViewRecord, b: ViewRecord) =>
    titleOf(a, config).localeCompare(titleOf(b, config), "en", { sensitivity: "base", numeric: true });
  // Without letters it is one list, across and then down like those under headings.
  const lists =
    given ??
    (sections.rest.letters
      ? undefined
      : [{ heading: null, records: sections.rest.as_given ? [...records] : [...records].sort(byName) }]);
  // Under the heading of the rest, when it has one.
  const Under = above ? "h3" : "h2";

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
                <div className={gridOf(config)}>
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
                <ul className="grid grid-cols-1 gap-x-10 md:grid-cols-2 xl:grid-cols-3">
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

      {first && leading.length > 0 ? (
        <section aria-labelledby={`${id}-first`} className="min-w-0">
          <h2 id={`${id}-first`} className="t-section mb-1.5 flex items-baseline gap-2.5">
            {first.title}
            <span className="tabular font-normal font-sans text-muted-foreground text-sm">
              {leading.length}
            </span>
          </h2>
          <ul className="grid grid-cols-1 gap-x-10 md:grid-cols-2 xl:grid-cols-3">
            {(given ? leading : leading.sort(byName)).map((record) => (
              <IndexRow
                key={record.id}
                record={record}
                says={grouped.has(record) ? "what" : "both"}
                config={firstConfig}
                actions={actions}
                now={now}
                timeZone={timeZone}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {restCards?.length === 0 ? null : (
        <section aria-label={sections.rest.title} className="min-w-0">
          {/* With nothing above them these are all there is, which the page's own title says. */}
          {above ? (
            <h2 className="t-section mb-3 flex items-baseline gap-2.5">
              {sections.rest.title}
              <span className="tabular font-normal font-sans text-muted-foreground text-sm">
                {(restCards ?? records).length}
              </span>
            </h2>
          ) : null}
          {restCards ? (
            <div className={gridOf(config)}>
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
          ) : lists ? (
            // A group is as wide as its notes need, so those with one or two share a line.
            <div className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
              {lists.map(({ heading, records: under }) => (
                <section
                  key={heading ?? ""}
                  aria-label={heading ?? undefined}
                  className={cn(
                    "flex min-w-0 flex-col",
                    under.length > 1 && "md:col-span-2",
                    under.length > 2 && "xl:col-span-3",
                  )}
                >
                  {heading ? (
                    <Under
                      className={cn(
                        "flex items-baseline pb-1.5",
                        // With no heading above it, it is one like the others over lines and cards.
                        above
                          ? "gap-2 border-foreground/25 border-b font-semibold text-sm"
                          : "t-section gap-2.5",
                      )}
                    >
                      <span className="inline-block first-letter:uppercase">{humanize(heading)}</span>
                      <span
                        className={cn(
                          "tabular font-normal font-sans text-muted-foreground",
                          above ? "text-xs" : "text-sm",
                        )}
                      >
                        {under.length}
                      </span>
                    </Under>
                  ) : null}
                  {/* Across, then down: the next in order is beside, not at the foot of a long column. */}
                  <ul
                    className={cn(
                      "grid flex-1 grid-cols-1 gap-x-10",
                      under.length > 1 && "md:grid-cols-2",
                      under.length > 2 && "xl:grid-cols-3",
                    )}
                  >
                    {under.map((record) => (
                      <IndexRow
                        key={record.id}
                        record={record}
                        under={heading}
                        says={told.has(record) ? "what" : "both"}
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
              {byLetter(records, (r) => titleOf(r, config)).map(({ letter, items }) => (
                <section key={letter} aria-label={letter} className="flex break-inside-avoid">
                  {/* In the margin, so that a letter with one name under it takes no line of its own. */}
                  <Under className="w-7 shrink-0 pt-3 font-heading font-medium text-[1.125rem] text-muted-foreground leading-[1.35rem] group-data-compact/shown:pt-1.5">
                    {letter}
                  </Under>
                  <ul className="min-w-0 flex-1">
                    {items.map((record) => (
                      <IndexRow
                        key={record.id}
                        record={record}
                        says={told.has(record) ? "what" : "both"}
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

/**
 * Close together, what there is no room for goes whole: half of "40 min" would say something else. It wraps to
 * a line that isn't shown, the first one too, as an empty item stands before it.
 */
const WHOLE = {
  list: "group-data-compact/shown:[&_li]:whitespace-nowrap group-data-compact/shown:[&_ul]:h-[1lh] group-data-compact/shown:[&_ul]:overflow-hidden group-data-compact/shown:[&_ul]:before:-mr-3.5 group-data-compact/shown:[&_ul]:before:w-0 group-data-compact/shown:[&_ul]:before:whitespace-pre group-data-compact/shown:[&_ul]:before:content-['_']",
  line: "group-data-compact/shown:flex group-data-compact/shown:h-[1lh] group-data-compact/shown:min-w-0 group-data-compact/shown:flex-1 group-data-compact/shown:flex-wrap group-data-compact/shown:before:w-0 group-data-compact/shown:before:whitespace-pre group-data-compact/shown:before:content-['_']",
  part: "group-data-compact/shown:whitespace-pre group-data-compact/shown:first:first-letter:uppercase",
};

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
  const parts = subtitleParts(record.data, config.header.subtitle);
  const separator = typeof config.header.subtitle === "object" ? config.header.subtitle.separator : "";
  const subtitle = parts.length === 0 || parts.join(separator) === under ? undefined : parts;
  const signal =
    says === "what" || isArchived(record) ? undefined : config.body.find((el) => el.type === "signal");
  const why = signal?.type === "signal" && firstSignal(signal.rules, record, { now, timeZone }) !== undefined;
  // Close together there is room for one of them, and the reason says more.
  const what = says === "both" && why ? "group-data-compact/shown:hidden" : "";
  const facts = says === "why" ? undefined : config.body.find((el) => el.type === "facts");
  const practice = config.body.find((el) => el.type === "practice");
  return (
    <li
      data-record-id={record.id}
      className="relative flex items-center gap-3 border-rule border-b py-2.5 group-data-compact/shown:py-1"
    >
      <RecordMark
        cards={config}
        record={record}
        size="sm"
        className="group-data-compact/shown:size-6 group-data-compact/shown:text-[0.625rem]"
      />
      {/* Close together, a note is one line: its name, then as much of the rest as fits. */}
      <div className="min-w-0 flex-1 group-data-compact/shown:flex group-data-compact/shown:items-baseline group-data-compact/shown:gap-x-2.5 group-data-compact/shown:[&_li>span[aria-hidden]]:self-center group-data-compact/shown:[&_li]:items-baseline">
        <a
          href={actions.detailHref(record)}
          className="t-title rounded-sm text-[1.125rem] outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline group-data-compact/shown:min-w-0 group-data-compact/shown:truncate group-data-compact/shown:text-base"
        >
          {titleOf(record, config)}
        </a>
        {subtitle && says !== "why" ? (
          <p
            className={cn("truncate text-muted-foreground text-sm first-letter:uppercase", WHOLE.line, what)}
          >
            {subtitle.map((part, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: positional config
              <span key={i} className={WHOLE.part}>
                {i > 0 ? separator : null}
                {part}
              </span>
            ))}
          </p>
        ) : facts ? (
          <div className={cn("min-w-0 flex-1 text-muted-foreground [&_ul]:text-sm", WHOLE.list, what)}>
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
        {signal && why ? (
          <div
            className={cn(
              "mt-0.5 min-w-0 group-data-compact/shown:mt-0 group-data-compact/shown:min-w-[min(11rem,60%)] group-data-compact/shown:flex-1",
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
