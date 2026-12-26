import { buttonClass } from "@core/views";
import { cn } from "cn";
import type { TFile } from "obsidian";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { monthFrom, weeksOf } from "./daily-notes.ts";
import { Icon } from "./icon.tsx";
import { fileHref, type Host } from "./ui.tsx";

export interface MonthOfDays {
  /** YYYY-MM */
  month: string;
  /** 0 is Sunday. */
  firstWeekday: number;
  /** The daily notes, by date. */
  written: ReadonlyMap<string, TFile>;
}

const dateIn = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
};
const monthOf = dateIn({ month: "long", year: "numeric" });
const longDay = dateIn({ weekday: "long", month: "long", day: "numeric" });
const weekday = dateIn({ weekday: "long" });
/** A Sunday, to name the days of the week from. */
const sunday = (after: number) => `2026-02-0${after + 1}`;

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * A month of the journal: a day with a note opens it, and the note of any other can be written. Beside the days on
 * a wide pane; on a narrow one it is a line above them until it is opened.
 */
export function JournalMonth({
  host,
  today,
  month: { month, firstWeekday, written },
  show,
}: {
  host: Host;
  today: string;
  month: MonthOfDays;
  show: (month: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, choose] = useState<string | null>(null);
  const [at, moveTo] = useState(today);
  const box = useRef<HTMLTableElement>(null);
  /** Where the keyboard goes once the month is drawn. */
  const next = useRef<string | null>(null);
  const weeks = weeksOf(month, firstWeekday);
  const days = weeks.flat().filter((d) => d !== null);
  // One stop for the Tab key, and the arrows from there.
  const stop = days.includes(at) ? at : days[0];
  // A note can come from elsewhere while its day is chosen: that day is a link then.
  const day = chosen !== null && days.includes(chosen) && !written.has(chosen) ? chosen : null;
  const gone = chosen !== null && written.has(chosen) ? chosen : null;
  const title = monthOf(`${month}-01`);

  useEffect(() => {
    const date = next.current;
    if (date === null || !date.startsWith(month)) return;
    next.current = null;
    box.current?.querySelector<HTMLElement>(`[data-day="${date}"]`)?.focus();
  }, [month]);
  // Its button went, with the keyboard on it.
  useEffect(() => {
    const page = box.current?.ownerDocument;
    if (gone === null || !page) return;
    choose(null);
    if (page.activeElement === page.body)
      box.current?.querySelector<HTMLElement>(`[data-day="${gone}"]`)?.focus({ preventScroll: true });
  }, [gone]);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    const from = days.indexOf((event.target as HTMLElement).dataset.day ?? "");
    if (step === undefined || from < 0 || event.altKey || event.metaKey) return;
    event.preventDefault();
    const to = days[from + step];
    if (to) box.current?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus();
  };

  return (
    <section
      aria-label="Calendar"
      className="min-w-0 max-w-[24rem] min-[58rem]:sticky min-[58rem]:top-8 min-[58rem]:col-start-2 min-[58rem]:row-start-1 min-[58rem]:self-start"
    >
      <div className="flex min-h-8 items-center">
        <h2 aria-live="polite" className="mr-auto font-semibold">
          <span className="hidden min-[58rem]:inline">{title}</span>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn(
              "flex h-11 items-center gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring min-[58rem]:hidden sm:h-8",
              !open && "font-normal text-muted-foreground text-sm hover:text-foreground",
            )}
          >
            {/* Not the month: the days below begin with its name. */}
            {open ? title : "Calendar"}
            <Icon
              name={open ? "chevron-up" : "chevron-down"}
              className={open ? "text-muted-foreground" : undefined}
            />
          </button>
        </h2>
        <div className={cn("items-center min-[58rem]:flex", open ? "flex" : "hidden")}>
          {today.startsWith(month) ? null : (
            <button
              type="button"
              onClick={() => {
                next.current = today;
                moveTo(today);
                show(today.slice(0, 7));
              }}
              className={buttonClass.quiet}
            >
              Today
            </button>
          )}
          <Turn icon="chevron-left" label="Earlier month" onClick={() => show(monthFrom(month, -1))} />
          <Turn icon="chevron-right" label="Later month" onClick={() => show(monthFrom(month, 1))} />
        </div>
      </div>
      <div className={cn("mt-1 min-[58rem]:block", open ? "block" : "hidden")}>
        <table ref={box} className="w-full table-fixed">
          <thead>
            <tr>
              {Array.from({ length: 7 }, (_, i) => weekday(sunday((firstWeekday + i) % 7))).map((name) => (
                <th
                  key={name}
                  scope="col"
                  abbr={name}
                  className="h-7 font-normal text-muted-foreground text-xs"
                >
                  <span aria-hidden>{name.slice(0, 2)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody onKeyDown={onKeyDown}>
            {weeks.map((week) => (
              <tr key={week.find((d) => d !== null)}>
                {week.map((date, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a place in the week, also where no day is
                  <td key={i} className="p-px">
                    {date === null ? null : (
                      <DayOfMonth
                        date={date}
                        today={date === today}
                        file={written.get(date)}
                        chosen={date === day}
                        choose={() => choose(date === day ? null : date)}
                        tabIndex={date === stop ? 0 : -1}
                        onFocus={() => moveTo(date)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {day === null ? null : (
          <div className="mt-3 border-rule border-t pt-3">
            <p role="status" className="mb-2.5 text-muted-foreground text-sm">
              Nothing written {day === today ? "today" : `on ${longDay(day)}`}.
            </p>
            <button
              type="button"
              onClick={() => (day === today ? host.openToday() : host.openDay(day))}
              className={buttonClass.outline}
            >
              {day === today ? "Write today’s note" : "Write this day’s note"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function Turn({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/4 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:size-8"
    >
      <Icon name={icon} />
    </button>
  );
}

function DayOfMonth({
  date,
  today,
  file,
  chosen,
  choose,
  ...focus
}: {
  date: string;
  today: boolean;
  file: TFile | undefined;
  chosen: boolean;
  choose: () => void;
  tabIndex: number;
  onFocus: () => void;
}) {
  const label = `${today ? "Today, " : ""}${longDay(date)}${file ? ", written" : ""}`;
  const look = cn(
    "tabular flex h-11 w-full items-center justify-center rounded-md border border-transparent text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-8",
    today && "border-input",
    chosen
      ? "bg-foreground font-semibold text-background"
      : file
        ? "bg-foreground/8 font-semibold text-foreground hover:bg-foreground/14"
        : "text-muted-foreground hover:bg-foreground/4 hover:text-foreground",
  );
  const number = Number(date.slice(-2));
  return file ? (
    <a href={fileHref(file)} aria-label={label} data-day={date} className={look} {...focus}>
      {number}
    </a>
  ) : (
    <button
      type="button"
      aria-label={label}
      aria-pressed={chosen}
      data-day={date}
      onClick={choose}
      className={look}
      {...focus}
    >
      {number}
    </button>
  );
}
