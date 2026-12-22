import type { CardSpec, SectionsSpec } from "@core/domain";
import { getField } from "@core/domain/client";
import { cn } from "@/lib/utils";
import { capitalizesSubtitle, subtitleText } from "@/lib/view-utils/card";
import { scalarText } from "@/lib/view-utils/format";
import { groupBySignals } from "@/lib/view-utils/signals";
import { CardRenderer } from "./card-renderer";
import { ElementRenderer } from "./elements";
import { RecordMark } from "./record-mark";
import { defaultDetailHref, type ViewActions, type ViewRecord } from "./types";

export interface SectionedCardsViewProps {
  records: readonly ViewRecord[];
  config: CardSpec;
  sections: SectionsSpec;
  actions?: ViewActions;
  now?: Date;
  /** The viewer's IANA zone: "today" for the groups and signal lines. UTC when missing. */
  timeZone?: string;
}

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
 * Cards grouped by attention (spec 01 `collection.sections`, redesign pass 2026-12-07): each group
 * (Relationships: "Follow-ups") shows its records as full cards, most urgent first; then the rest
 * section lists everyone A–Z as a compact index, with kraft letter tabs (the rail's divider)
 * when `letters` is set. Server-renderable, like the card grid.
 */
export function SectionedCardsView({
  records,
  config,
  sections,
  actions,
  now,
  timeZone,
}: SectionedCardsViewProps) {
  const at = now ?? new Date();
  const groups = groupBySignals(sections.groups, records, { now: at, timeZone })
    .map((g, i) => ({ ...g, empty: sections.groups[i]?.empty }))
    .filter((g) => g.items.length > 0 || g.empty !== undefined);
  // `rest.layout: "cards"`: only what no group holds, in the collection's own order.
  const grouped = new Set(groups.flatMap((g) => g.items.map((i) => i.record)));
  const restCards = sections.rest.layout === "cards" ? records.filter((r) => !grouped.has(r)) : undefined;
  const href = actions?.detailHref ?? defaultDetailHref;
  const signal = config.body.find((el) => el.type === "signal");
  const facts = config.body.find((el) => el.type === "facts");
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
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-x-6 gap-y-10">
          {groups.map((group, gi) => (
            <section key={group.title} aria-labelledby={`section-${gi}`} className="min-w-0">
              <h2 id={`section-${gi}`} className="t-section mb-3.5 flex items-baseline gap-2.5">
                {group.title}
                <span className="tabular font-normal font-sans text-muted-foreground text-sm">
                  {group.items.length}
                </span>
              </h2>
              {group.items.length === 0 ? <p className="text-muted-foreground">{group.empty}</p> : null}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
                {group.items.map(({ record }) => (
                  <CardRenderer
                    key={record.id}
                    data={record}
                    config={config}
                    actions={actions}
                    now={at}
                    timeZone={timeZone}
                    titleAs="h3"
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}

      {restCards?.length === 0 ? null : (
        <section aria-labelledby="section-rest" className="min-w-0">
          <h2 id="section-rest" className="t-section mb-5 flex items-baseline gap-2.5">
            {sections.rest.title}
            <span className="tabular font-normal font-sans text-muted-foreground text-sm">
              {(restCards ?? records).length}
            </span>
          </h2>
          {restCards ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
              {restCards.map((record) => (
                <CardRenderer
                  key={record.id}
                  data={record}
                  config={config}
                  actions={actions}
                  now={at}
                  timeZone={timeZone}
                  titleAs="h3"
                />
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
                  {letter ? (
                    // The box's kraft divider: a tab with the letter standing on the rule.
                    <h3 className="flex items-end border-foreground/25 border-b">
                      <span className="inline-flex h-7 min-w-9 items-center justify-center rounded-t-md border border-sidebar-border border-b-0 bg-sidebar px-2.5 font-heading dark:border-border dark:bg-secondary font-medium text-[1.0625rem] text-sidebar-foreground">
                        {letter}
                      </span>
                    </h3>
                  ) : null}
                  <ul>
                    {items.map((record) => {
                      const subtitle = subtitleText(record.data, config.header.subtitle);
                      return (
                        <li
                          key={record.id}
                          data-record-id={record.id}
                          className="group/row relative flex items-center gap-3 border-rule border-b py-3"
                        >
                          <RecordMark cards={config} record={record} size="sm" />
                          <div className="min-w-0 flex-1">
                            <a
                              href={href(record)}
                              className="t-title rounded-sm text-[1.125rem] outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline"
                            >
                              {titleOf(record, config)}
                            </a>
                            {subtitle ? (
                              <p
                                className={cn(
                                  "truncate text-muted-foreground text-sm",
                                  capitalizesSubtitle(config.header.subtitle) && "first-letter:uppercase",
                                )}
                              >
                                {subtitle}
                              </p>
                            ) : facts ? (
                              <div className="text-muted-foreground [&_ul]:text-sm">
                                <ElementRenderer
                                  element={facts}
                                  record={record}
                                  actions={actions}
                                  now={at}
                                  timeZone={timeZone}
                                />
                              </div>
                            ) : null}
                            {signal ? (
                              <div
                                className={cn(
                                  "mt-0.5 text-xs",
                                  // The card's signal line, without its card footer chrome.
                                  "[&_ul]:mx-0 [&_ul]:mt-0 [&_ul]:border-0 [&_ul]:px-0 [&_ul]:pt-0 [&_ul]:text-xs [&_li]:font-normal",
                                )}
                              >
                                <ElementRenderer
                                  element={signal}
                                  record={record}
                                  actions={actions}
                                  now={at}
                                  timeZone={timeZone}
                                />
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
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
