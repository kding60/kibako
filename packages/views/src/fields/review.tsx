import { dayPhrase, getField, openItems, relativeDays, todayNumber } from "@core/vault/view";
import { cn } from "cn";
import { CalendarClockIcon, ChevronDownIcon } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { buttonClass } from "../chrome/button.ts";
import { ViewHostContext } from "../host.ts";
import type { PatchResult } from "../types.ts";

/** What the task says when its type has no words for it. One with other words was written by hand, and is only ever moved. */
const AGAIN = "Do it again";
const IN: readonly { days: number; name: string }[] = [
  { days: 1, name: "Tomorrow" },
  { days: 3, name: "In 3 days" },
  { days: 7, name: "In a week" },
  { days: 30, name: "In a month" },
];

/** The week from today, by the names of its days. */
const week = (today: number) =>
  Array.from({ length: 7 }, (_, days) => {
    const name = dayPhrase(days, today);
    return { days, name: name.charAt(0).toUpperCase() + name.slice(1) };
  });

export const isoDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

/** The less it is known, the sooner. `rating` is a part of the whole; 0 is no rating, so nothing to go by. */
function suggested(rating: number): number | undefined {
  if (rating <= 0) return undefined;
  return rating <= 0.2 ? 1 : rating <= 0.4 ? 3 : rating <= 0.6 ? 7 : 30;
}

/** The day to practise this again, or to do what is planned: says it when there is one, and sets or moves it in two presses. */
export function ReviewDay({
  spec,
  rating = 0,
  data,
  save,
  now,
  timeZone,
}: {
  /** `what`: it is a plan, whose task says this, and is for the coming week. */
  spec: { field: string; label: string; what?: string };
  rating?: number;
  data: Record<string, unknown>;
  /** `due: null` takes the task away; without `index` it is a new one. */
  save?: (task: { what: string; due: string | null }, index?: number) => Promise<PatchResult>;
  now: Date;
  timeZone: string;
}) {
  const { notify } = useContext(ViewHostContext);
  const id = useId();
  const today = todayNumber({ now, timeZone });
  const words = spec.what ?? AGAIN;
  // Of a plan only its own task: another one there, such as something to buy for it, keeps its day.
  const open = openItems(
    getField(data, spec.field),
    { label_key: "what", date_key: "due", done_key: "done" },
    today,
  ).find(({ label }) => spec.what === undefined || label === spec.what);
  // What was chosen, until the note is read again. Nothing more can be chosen meanwhile: it would be added twice.
  const [saving, setSaving] = useState<{ on: object; day: number | null } | null>(null);
  const busy = saving?.on === data;
  const day = busy ? saving.day : open ? (open.days === undefined ? undefined : today + open.days) : null;
  const [picking, setPicking] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const wasPicking = useRef(false);
  useEffect(() => {
    if (picking) input.current?.focus();
    else if (wasPicking.current) select.current?.focus();
    wasPicking.current = picking;
  }, [picking]);

  const set = async (to: number | null) => {
    setPicking(false);
    if (!save || busy || to === day) return;
    setSaving({ on: data, day: to });
    const result = await save(
      { what: open?.label ?? words, due: to === null ? null : isoDay(to) },
      open?.index,
    );
    if (result.ok) return;
    setSaving(null);
    notify(result.message);
  };

  if (picking)
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const ms = Date.parse(input.current?.value ?? "");
          if (!Number.isNaN(ms)) void set(Math.round(ms / 86_400_000));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          setPicking(false);
        }}
      >
        <label htmlFor={id} className="sr-only">
          {spec.label}
        </label>
        <input
          ref={input}
          id={id}
          type="date"
          required
          min={isoDay(today)}
          defaultValue={isoDay(Math.max(day ?? 0, today + (spec.what ? 7 : 1)))}
          className="h-10 rounded-md border border-input bg-card px-2 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:text-sm"
        />
        <button type="submit" className={buttonClass.outline}>
          Set
        </button>
        <button type="button" className="link text-sm" onClick={() => setPicking(false)}>
          Cancel
        </button>
      </form>
    );

  const late = typeof day === "number" && day < today;
  const text =
    day === null
      ? spec.what
        ? "Plan a day"
        : spec.label
      : day === undefined
        ? `${spec.label}: no date`
        : late
          ? `${spec.label}: was due ${relativeDays(day - today)}`
          : `${spec.label}: ${dayPhrase(day - today, today)}`;
  const best = suggested(rating);
  return (
    <span
      className={cn(
        buttonClass.outline,
        "relative has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-ring has-[select:focus-visible]:outline-offset-2",
        late && "text-pending-foreground",
        !save && "opacity-60",
      )}
    >
      <CalendarClockIcon aria-hidden />
      <span aria-hidden>{text}</span>
      <ChevronDownIcon aria-hidden className="opacity-70" />
      {/* The system's own menu lies over it, as above a collection: right on a phone too. */}
      <select
        ref={select}
        aria-label={text}
        aria-disabled={busy}
        disabled={!save}
        value=""
        onChange={({ target: { value } }) => {
          if (value === "pick") setPicking(true);
          else void set(value === "none" ? null : today + Number(value));
        }}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      >
        <option value="" hidden>
          {text}
        </option>
        {(spec.what ? week(today) : IN).map(({ days, name }) => (
          <option key={days} value={days}>
            {days === best ? `${name} (suggested)` : name}
          </option>
        ))}
        <option value="pick">Pick a date…</option>
        {open?.label === words ? (
          <option value="none">{spec.what ? "Not any more" : `No ${spec.label.toLowerCase()}`}</option>
        ) : null}
      </select>
    </span>
  );
}
