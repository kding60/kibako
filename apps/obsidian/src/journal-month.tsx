import type { DatedLine } from "@core/vault/view";
import { buttonClass, LineIcon, type ViewRecord } from "@core/views";
import { cn } from "cn";
import type { TFile } from "obsidian";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { monthFrom, weeksOf } from "./daily-notes.ts";
import { ROW } from "./home.tsx";
import { Icon } from "./icon.tsx";
import { fileHref, type Host, noteHref } from "./ui.tsx";

/** Due lines beside the month before "Show all": about as high as the month. */
const SHOWN = 4;

export interface MonthOfDays {
  /** YYYY-MM */
  month: string;
  /** 0 is Sunday. */
  firstWeekday: number;
  /** The daily notes, by date. */
  written: ReadonlyMap<string, TFile>;
  /** What is due or comes round this month, by day. */
  lines: DatedLine<ViewRecord>[];
}

const dateIn = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
};
const monthOf = dateIn({ month: "long", year: "numeric" });
const monthAlone = dateIn({ month: "long" });
const longDay = dateIn({ weekday: "long", month: "long", day: "numeric" });
const weekday = dateIn({ weekday: "long" });
const shortDay = (date: string) => `${weekday(date).slice(0, 3)} ${Number(date.slice(-2))}`;
/** A Sunday, to name the days of the week from. */
const sunday = (after: number) => `2026-02-0${after + 1}`;

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** A month of the journal: a day with a note opens it, any other shows what is due and can be written. */
export function JournalMonth({
  host,
  today,
  month: { month, firstWeekday, written, lines },
  show,
}: {
  host: Host;
  today: string;
  month: MonthOfDays;
  show: (month: string) => void;
}) {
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
      className="mb-10 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-7 sm:grid-cols-[17.5rem_minmax(0,1fr)]"
    >
      <div>
        <div className="mb-2 flex h-8 items-center">
          <h2 aria-live="polite" className="mr-auto font-semibold">
            {monthOf(`${month}-01`)}
          </h2>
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
                        due={lines.filter((l) => l.date === date)}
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
      </div>
      {day === null ? (
        <Due key={month} title={`In ${monthAlone(`${month}-01`)}`} lines={lines} today={today} />
      ) : (
        <div className="min-w-0">
          <Due
            key={day}
            title={day === today ? "Today" : longDay(day)}
            lines={lines.filter((l) => l.date === day)}
            today={today}
            alone
          />
          <button
            type="button"
            onClick={() => (day === today ? host.openToday() : host.openDay(day))}
            className={cn(buttonClass.outline, "mt-4")}
          >
            {day === today ? "Write today’s note" : "Write this day’s note"}
          </button>
        </div>
      )}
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
  due,
  chosen,
  choose,
  ...focus
}: {
  date: string;
  today: boolean;
  file: TFile | undefined;
  due: DatedLine<ViewRecord>[];
  chosen: boolean;
  choose: () => void;
  tabIndex: number;
  onFocus: () => void;
}) {
  const late = due.some((l) => l.signal.tone === "warn");
  const label = [
    `${today ? "Today, " : ""}${longDay(date)}`,
    file ? "written" : "",
    due.length > 0
      ? `${due.length} ${due.length === 1 ? "reminder" : "reminders"}${late ? ", late" : ""}`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
  const look = cn(
    "tabular relative flex h-11 w-full items-center justify-center rounded-md border border-transparent text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-9",
    today && "border-input",
    chosen
      ? "bg-foreground font-semibold text-background"
      : file
        ? "bg-foreground/8 font-semibold text-foreground hover:bg-foreground/14"
        : "text-muted-foreground hover:bg-foreground/4 hover:text-foreground",
  );
  const inside = (
    <>
      {Number(date.slice(-2))}
      {due.length > 0 ? (
        <span
          aria-hidden
          className={cn(
            "absolute bottom-1 size-1 rounded-full",
            chosen ? "bg-background" : late ? "bg-pending" : "bg-primary",
          )}
        />
      ) : null}
    </>
  );
  return file ? (
    <a href={fileHref(file)} aria-label={label} data-day={date} className={look} {...focus}>
      {inside}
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
      {inside}
    </button>
  );
}

function Due({
  title,
  lines,
  today,
  alone = false,
}: {
  title: string;
  lines: DatedLine<ViewRecord>[];
  today: string;
  /** Of one day, which the title names. */
  alone?: boolean;
}) {
  const [all, showAll] = useState(alone);
  const list = useRef<HTMLUListElement>(null);
  const shown = all || lines.length <= SHOWN + 1 ? lines : lines.slice(0, SHOWN);
  return (
    <div className="min-w-0">
      <h3 aria-live="polite" className="mb-2 flex h-8 items-center font-semibold">
        {title}
      </h3>
      {lines.length === 0 ? (
        <p className="border-rule border-t pt-3 text-muted-foreground text-sm">
          {alone ? "Nothing written, and nothing due." : "Nothing due."}
        </p>
      ) : (
        <ul ref={list} className="border-rule border-t">
          {shown.map(({ record, signal, date }, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a note can have the same task twice
            <li key={`${record.id}/${date}/${i}`} className="border-rule border-b">
              <a href={noteHref(record)} className={cn(ROW, "items-baseline py-2 text-sm")}>
                {alone ? null : (
                  <span className="tabular w-14 shrink-0 text-muted-foreground">
                    {date === today ? "Today" : shortDay(date)}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{record.title}</span>
                  <span
                    className={cn(
                      "flex items-start gap-1.5",
                      signal.tone === "warn" ? "text-pending-foreground" : "text-muted-foreground",
                    )}
                  >
                    <LineIcon name={signal.icon} />
                    <span className="line-clamp-2 first-letter:uppercase">
                      {signal.text}
                      {signal.tone === "warn" ? " · late" : ""}
                    </span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {shown.length < lines.length ? (
        <button
          type="button"
          className="link mt-3 text-sm"
          onClick={() => {
            showAll(true);
            // The button goes: the first line it brought takes the keyboard.
            window.requestAnimationFrame(() => list.current?.querySelectorAll("a")[SHOWN]?.focus());
          }}
        >
          Show all {lines.length}
        </button>
      ) : null}
    </div>
  );
}
