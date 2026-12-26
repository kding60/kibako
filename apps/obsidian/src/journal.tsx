import { buttonClass, EmptyState, Menu, PageHeader } from "@core/views";
import { cn } from "cn";
import { Keymap } from "obsidian";
import { useEffect, useMemo, useRef } from "react";
import { NoteContext } from "./context.ts";
import { byMonth, type Entry } from "./daily-notes.ts";
import { Icon } from "./icon.tsx";
import { JournalMonth, type MonthOfDays } from "./journal-month.tsx";
import { Markdown } from "./markdown.tsx";
import type { Day } from "./store.ts";
import { fileHref, type Host, now } from "./ui.tsx";

const dateIn = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
};
const monthOf = dateIn({ month: "long", year: "numeric" });
const weekdayOf = dateIn({ weekday: "long" });
const dayOf = dateIn({ month: "short", day: "numeric" });

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** The person's own day, not the one in Greenwich. */
export const today = (): string => {
  const d = now();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

export function Journal({
  host,
  entries,
  more,
  headings,
  heading,
  choose,
  showMore,
  month,
  showMonth,
}: {
  host: Host;
  entries: Entry<Day>[];
  /** There are earlier days. */
  more: boolean;
  /** The headings that can be read by themselves. */
  headings: string[];
  /** The one that is; null for whole days. */
  heading: string | null;
  choose: (heading: string | null) => void;
  showMore: () => void;
  /** null while Obsidian's Daily notes is off: no day can be written then. */
  month: MonthOfDays | null;
  showMonth: (month: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<number | null>(null);
  // The first day that "Show earlier days" brought takes the keyboard.
  useEffect(() => {
    if (before.current === null || entries.length <= before.current) return;
    box.current?.querySelectorAll<HTMLElement>(".kibako-day > h3 > a")[before.current]?.focus();
    before.current = null;
  }, [entries.length]);
  const now = today();
  const beside = host.calendarShown ? month : null;
  return (
    <div
      ref={box}
      className={cn("mx-auto px-4 pt-7 pb-16 sm:px-8 sm:pt-10", beside ? "max-w-[70rem]" : "max-w-[56rem]")}
    >
      <PageHeader title="Journal">
        <button type="button" onClick={host.openToday} className={buttonClass.outline}>
          Write today’s note
        </button>
      </PageHeader>
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-x-12",
          beside && "min-[58rem]:grid-cols-[minmax(0,1fr)_15rem] min-[58rem]:grid-rows-[auto_1fr]",
        )}
      >
        {headings.length > 0 || month ? (
          <div className="mb-8 -ml-2 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
            {headings.length > 0 ? (
              <Menu
                label="All headings"
                value={heading ?? ""}
                onChange={(value) => choose(value === "" ? null : value)}
                options={headings.map((name) => ({ value: name, name }))}
              />
            ) : null}
            {month ? (
              <button
                type="button"
                aria-expanded={host.calendarShown}
                onClick={() => host.showCalendar(!host.calendarShown)}
                className={buttonClass.quiet}
              >
                <Icon name="calendar-days" />
                Calendar
              </button>
            ) : null}
            <span role="status" className="tabular ml-1 text-muted-foreground">
              {heading === null ? "" : `${more ? "Newest " : ""}${days(entries.length)}`}
            </span>
          </div>
        ) : null}
        {beside ? <JournalMonth host={host} today={now} month={beside} show={showMonth} /> : null}
        <div className="min-w-0 min-[58rem]:col-start-1">
          {entries.length === 0 ? (
            <EmptyState
              title={heading === null ? "No daily notes" : `Nothing under ${heading} yet`}
              illustration="caught-up"
            >
              {heading === null
                ? "The notes that Obsidian’s Daily notes makes show up here, newest first."
                : "What you write under this heading shows up here, whatever the day."}
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-10">
              {byMonth(entries).map(({ month, entries: inMonth }) => (
                <section key={month} aria-label={monthOf(`${month}-01`)} className="min-w-0">
                  <h2 className="t-section mb-2">{monthOf(`${month}-01`)}</h2>
                  <ul className="border-rule border-t">
                    {inMonth.map((entry) => (
                      <DayRow
                        key={entry.day.file.path}
                        host={host}
                        entry={entry}
                        heading={heading}
                        today={entry.day.date === now}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              {more ? (
                <button
                  type="button"
                  className="link self-start text-sm"
                  onClick={() => {
                    before.current = entries.length;
                    showMore();
                  }}
                >
                  Show earlier days
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DayRow({
  host,
  entry: { day, parts },
  heading,
  today,
}: {
  host: Host;
  entry: Entry<Day>;
  heading: string | null;
  today: boolean;
}) {
  const { file, date } = day;
  const { app, store } = host;
  // Links and pictures are looked up from the day they are in.
  const place = useMemo(() => ({ app, path: file.path }), [app, file.path]);
  const weekday = today ? "Today" : weekdayOf(date);
  const name = `${weekday}, ${dayOf(date)}`;
  return (
    <li
      data-source={file.path}
      className="kibako-day grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 border-rule border-b py-4 sm:grid-cols-[7rem_minmax(0,1fr)_auto]"
    >
      <h3>
        <a
          href={fileHref(file)}
          className="flex items-baseline gap-x-2 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:flex-col"
        >
          <span className="font-semibold">{weekday}</span>
          <span className="tabular text-muted-foreground text-sm">{dayOf(date)}</span>
        </a>
      </h3>
      {/* A day is read here and changed in its note: a box would look ticked and not be. Space is a click too. */}
      <div
        onClickCapture={(event) => {
          if (!(event.target as Element).matches?.('input[type="checkbox"]')) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className="flex min-w-0 flex-col gap-3 max-sm:order-last max-sm:col-span-full"
      >
        <NoteContext.Provider value={place}>
          {parts.map((part, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a day can have a heading twice
            <div key={i}>
              {part.heading !== null && heading === null ? (
                <h4 className="mb-0.5 font-semibold text-sm">{part.heading}</h4>
              ) : null}
              <Markdown value={part.text} />
              {part.cut ? (
                <p className="mt-1.5 text-sm">
                  <a href={fileHref(file)} aria-label={`Read the rest of ${name}`} className="link">
                    Read the rest
                  </a>
                </p>
              ) : null}
            </div>
          ))}
        </NoteContext.Provider>
        {parts.length === 0 ? <p className="text-muted-foreground text-sm">Nothing written.</p> : null}
      </div>
      <button
        type="button"
        data-on-hover=""
        aria-label={`Edit ${name}`}
        onClick={(event) =>
          host.write(
            file,
            Keymap.isModEvent(event.nativeEvent),
            heading === null ? undefined : store.lineOfHeading(file, heading),
          )
        }
        className="-my-2.5 -mr-3 flex size-11 items-center justify-center gap-1.5 self-start rounded-md text-muted-foreground text-sm sm:-my-1 sm:-mr-2 sm:h-8 sm:w-auto sm:px-2 outline-none transition-colors hover:bg-foreground/4 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name="pencil" />
        <span className="max-sm:hidden">Edit</span>
      </button>
    </li>
  );
}
