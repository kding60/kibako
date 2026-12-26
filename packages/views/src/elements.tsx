import type { ViewElement } from "@core/vault/view";
import { firstSignal, getField } from "@core/vault/view";
import { cn } from "cn";
import { useContext, useMemo } from "react";
import { BadgeField } from "./fields/badge.tsx";
import { FieldRenderer } from "./fields/field-renderer.tsx";
import { PracticeStars } from "./fields/practice.tsx";
import { ViewHostContext } from "./host.ts";
import { LineIcon, ViewIcon } from "./icons.tsx";
import type { ViewActions, ViewRecord } from "./types.ts";
import { usePress } from "./use-press.ts";
import { factValue, initialsOf, tintStyle } from "./utils/card.ts";
import { formatNumber, humanize, scalarText, toFiniteNumber, unitText } from "./utils/format.ts";

export interface ElementProps {
  element: ViewElement;
  record: ViewRecord;
  actions: ViewActions;
  now: Date;
  /** The viewer's IANA zone: "today" for signal lines. */
  timeZone: string;
}

const buttonClass =
  "relative z-10 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-pressed:text-primary [&_svg]:size-4";

/** A checkbox field on the card: saved to the note, shown at once. */
function Toggle({
  element,
  record,
  actions,
}: {
  element: Extract<ViewElement, { type: "toggle" }>;
  record: ViewRecord;
  actions: ViewActions;
}) {
  const { patchField } = actions;
  const [pressed, press] = usePress(
    record,
    getField(record.data, element.field) === true,
    patchField && ((on) => patchField(record, element.field, on)),
  );
  return (
    <button
      type="button"
      className={buttonClass}
      aria-pressed={pressed}
      data-on-hover=""
      disabled={!patchField}
      title={element.label}
      onClick={() => press(!pressed)}
    >
      <ViewIcon name={element.icon} filled={pressed} />
      <span className="sr-only">{element.label}</span>
    </button>
  );
}

/** Initials in a circle tinted by the name. Exported for the page header, which draws it larger. */
export function Avatar({
  element,
  record,
  className,
}: {
  element: Extract<ViewElement, { type: "avatar" }>;
  record: ViewRecord;
  className?: string;
}) {
  const name = scalarText(getField(record.data, element.field)) ?? record.title ?? "";
  const initials = initialsOf(name);
  if (!initials) return null;
  return (
    <span
      aria-hidden
      style={tintStyle(name)}
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-full bg-(--cover-bg) font-heading font-medium text-(--cover-ink) text-lg",
        className,
      )}
    >
      {initials}
    </span>
  );
}

/** Icon + value facts ("25 min", "610 kcal", stars). Missing values are skipped. */
function Facts({
  element,
  record,
}: {
  element: Extract<ViewElement, { type: "facts" }>;
  record: ViewRecord;
}) {
  const items = element.items.flatMap((item) => {
    const value = factValue(record.data, item.field);
    if (value === undefined || value === null || value === "") return [];
    if (item.renderer === "times" && !(Array.isArray(value) && value.length > 0)) return [];
    return [{ item, value }];
  });
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm">
      {items.map(({ item, value }, i) => {
        // Plain numbers and text use the row's own formatting.
        const bare = item.renderer === undefined || item.renderer === "number";
        const n = bare ? toFiniteNumber(value) : undefined;
        const text = typeof value === "string" && bare ? humanize(value) : undefined;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: positional config
          <li key={i} className="inline-flex min-w-0 items-start gap-1.5" title={item.label}>
            <LineIcon name={item.icon} className="size-3.5 text-muted-foreground" />
            {/* A date alone doesn't say what happened then, nor a number of times what was done. */}
            {item.renderer === "date" || item.renderer === "times" ? (
              <span className="text-muted-foreground">{item.label}</span>
            ) : (
              <span className="sr-only">{item.label}: </span>
            )}
            {n !== undefined ? (
              <span className="tabular">
                {formatNumber(n, item.decimals)}
                {item.unit ? <span className="text-muted-foreground">{unitText(item.unit)}</span> : null}
              </span>
            ) : text !== undefined ? (
              <span className="inline-block max-w-full truncate first-letter:uppercase">{text}</span>
            ) : (
              <FieldRenderer value={value} renderer={item.renderer} display={item} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

const SIGNAL_TONE = {
  warn: "text-pending-foreground",
  neutral: "text-muted-foreground",
} as const;

/** In a compact list it is one line: the words are cut short, never the day. */
const COMPACT_REASON = {
  all: "group-data-compact/shown:in-[li[data-record-id]]:flex group-data-compact/shown:in-[li[data-record-id]]:min-w-0",
  what: "group-data-compact/shown:in-[li[data-record-id]]:truncate group-data-compact/shown:in-[li[data-record-id]]:first-letter:uppercase",
  when: "group-data-compact/shown:in-[li[data-record-id]]:shrink-0 group-data-compact/shown:in-[li[data-record-id]]:whitespace-pre",
};

/** "Why this matters now": the first matching rule, pinned to the bottom of the card body. */
function SignalLine({
  element,
  record,
  now,
  timeZone,
}: {
  element: Extract<ViewElement, { type: "signal" }>;
  record: ViewRecord;
  now: Date;
  timeZone: string;
}) {
  const signal = firstSignal(element.rules, record, { now, timeZone });
  if (!signal) return null;
  const [, what = signal.text, when] = /^(.*)( · [^·]*)$/.exec(signal.text) ?? [];
  return (
    <ul className="-mx-4 mt-auto flex flex-col gap-0.5 border-rule border-t px-4 pt-3 text-sm">
      <li className={cn("flex items-start gap-1.5 font-medium", SIGNAL_TONE[signal.tone])}>
        <LineIcon name={signal.icon} />
        {/* Two lines at most: a task's due date comes last and must not be cut off. */}
        <span className={cn("line-clamp-2 first-letter:uppercase", COMPACT_REASON.all)}>
          <span className={COMPACT_REASON.what}>{what}</span>
          {when ? <span className={COMPACT_REASON.when}>{when}</span> : null}
        </span>
      </li>
    </ul>
  );
}

/** A quiet paragraph of a text field, cut off after a few lines (e.g. an article's summary). */
function Excerpt({
  element,
  record,
}: {
  element: Extract<ViewElement, { type: "excerpt" }>;
  record: ViewRecord;
}) {
  const { words } = useContext(ViewHostContext);
  const value = getField(record.data, element.field);
  const said = useMemo(() => (typeof value === "string" ? words(value) : ""), [value, words]);
  if (said.trim() === "") return null;
  return (
    <p className="line-clamp-3 max-w-[62ch] whitespace-pre-line text-muted-foreground text-sm leading-6">
      {said}
    </p>
  );
}

/** One card element. */
export function ElementRenderer({ element, record, actions, now, timeZone }: ElementProps) {
  const { patchField } = actions;
  switch (element.type) {
    case "practice":
      return (
        <PracticeStars
          spec={element}
          data={record.data}
          save={patchField && ((value) => patchField(record, element.field, value))}
          className="-ml-0.5 w-fit"
        />
      );
    case "badge_list":
      return <BadgeField value={getField(record.data, element.field)} max={element.max} />;
    case "excerpt":
      return <Excerpt element={element} record={record} />;
    case "toggle":
      return <Toggle element={element} record={record} actions={actions} />;
    case "avatar":
      return <Avatar element={element} record={record} />;
    case "facts":
      return <Facts element={element} record={record} />;
    case "signal":
      return <SignalLine element={element} record={record} now={now} timeZone={timeZone} />;
  }
}

export function ElementList({
  elements,
  record,
  actions,
  now,
  timeZone,
  className,
}: {
  elements: ViewElement[] | undefined;
  record: ViewRecord;
  actions: ViewActions;
  now: Date;
  timeZone: string;
  className?: string;
}) {
  if (!elements || elements.length === 0) return null;
  const shared = { record, actions, now, timeZone };
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-2", className)}>
      {elements.map((el, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: positional config
        <ElementRenderer key={i} element={el} {...shared} />
      ))}
    </div>
  );
}
