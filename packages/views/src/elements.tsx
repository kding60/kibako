import type { ViewAction, ViewElement } from "@core/domain";
import { evaluateSignals, getField } from "@core/domain/client";
import { cn } from "cn";
import { useContext, useState } from "react";
import { BadgeField } from "./fields/badge.tsx";
import { FieldRenderer } from "./fields/field-renderer.tsx";
import { ViewHostContext } from "./host.ts";
import { LineIcon, ViewIcon } from "./icons.tsx";
import type { ViewActions, ViewRecord } from "./types.ts";
import { factValue, initialsOf, tintStyle } from "./utils/card.ts";
import { formatNumber, humanize, scalarText, toFiniteNumber } from "./utils/format.ts";
import { SAFE_LINK_REL, safeHref } from "./utils/links.ts";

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

type PatchAction = Extract<ViewAction, { type: "patch_field" }>;

const isToggleOn = (action: PatchAction, record: ViewRecord): boolean | undefined =>
  "toggle" in action ? getField(record.data, action.field) === true : undefined;

/** Card button: a link for open_url, a button for a field it changes. */
function ActionButton({
  element,
  record,
  actions,
}: {
  element: Extract<ViewElement, { type: "button" }>;
  record: ViewRecord;
  actions: ViewActions;
}) {
  const { notify } = useContext(ViewHostContext);
  const { action, label, icon } = element;
  // What a press makes of it, shown until the note itself changes.
  const [optimistic, setOptimistic] = useState<{ from: ViewRecord; on: boolean } | null>(null);
  const saved = action.type === "patch_field" ? isToggleOn(action, record) : undefined;
  const pressed = saved !== undefined && optimistic?.from === record ? optimistic.on : saved;
  const content = (
    <>
      <ViewIcon name={icon} filled={pressed === true} />
      {label ? <span className={cn(icon !== undefined && "sr-only")}>{label}</span> : null}
    </>
  );
  if (action.type === "open_url") {
    const href = safeHref(getField(record.data, action.field));
    if (!href) return null;
    return (
      <a href={href} target="_blank" rel={SAFE_LINK_REL} className={buttonClass}>
        {content}
      </a>
    );
  }
  const { patchField } = actions;
  const onClick = async () => {
    if (pressed !== undefined) setOptimistic({ from: record, on: !pressed });
    const result = await patchField?.(record, action.field, "toggle" in action ? !pressed : action.value);
    if (result?.ok !== false) return;
    setOptimistic(null);
    notify(result.message);
  };
  return (
    <button
      type="button"
      className={buttonClass}
      aria-pressed={pressed}
      disabled={!patchField}
      title={icon === undefined ? undefined : label}
      onClick={() => void onClick()}
    >
      {content}
    </button>
  );
}

function MetricRow({
  element,
  record,
}: {
  element: Extract<ViewElement, { type: "metric_row" }>;
  record: ViewRecord;
}) {
  const metrics = element.metrics.flatMap((m) => {
    const value = getField(record.data, m.field);
    if (value === undefined || value === null || value === "") return [];
    return [{ ...m, value }];
  });
  if (metrics.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {metrics.map((m) => {
        const n = toFiniteNumber(m.value);
        return (
          <div key={m.field} className="flex items-baseline gap-1">
            <dt className="text-muted-foreground">{m.label}</dt>
            <dd className="tabular font-medium">
              {m.renderer && m.renderer !== "number" ? (
                <FieldRenderer value={m.value} renderer={m.renderer} display={{ unit: m.unit }} />
              ) : n !== undefined ? (
                <>
                  {formatNumber(n)}
                  {m.unit ? <span className="font-normal text-muted-foreground">{m.unit}</span> : null}
                </>
              ) : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/**
 * Initials in a tinted circle; the tint follows `tint_field` (e.g. relationship type) or the name.
 * Exported for the record page header, which reuses the card's avatar at a larger size.
 */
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
  const tint = (element.tint_field && scalarText(getField(record.data, element.tint_field))) || name;
  return (
    <span
      aria-hidden
      style={tintStyle(tint)}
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
    return [{ item, value }];
  });
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm">
      {items.map(({ item, value }, i) => {
        const n = item.renderer === undefined ? toFiniteNumber(value) : undefined;
        const text = typeof value === "string" && item.renderer === undefined ? humanize(value) : undefined;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: positional config
          <li key={i} className="inline-flex min-w-0 items-start gap-1.5" title={item.label}>
            <LineIcon name={item.icon} className="size-3.5 text-muted-foreground" />
            <span className="sr-only">{item.label}: </span>
            {n !== undefined ? (
              <span className="tabular">
                {formatNumber(n)}
                {item.unit ? <span className="text-muted-foreground">{`\u00a0${item.unit}`}</span> : null}
              </span>
            ) : text !== undefined ? (
              <span className="inline-block max-w-full truncate first-letter:uppercase">{text}</span>
            ) : (
              <FieldRenderer
                value={value}
                renderer={item.renderer}
                display={{ label: item.label, unit: item.unit, format: item.format }}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export const SIGNAL_TONE = {
  accent: "text-primary",
  warn: "text-pending-foreground",
  neutral: "text-muted-foreground",
} as const;

/** "Why this matters now": the first matching rule(s), pinned to the bottom of the card body. */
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
  const signals = evaluateSignals(element.rules, record, { now, timeZone }, element.max);
  if (signals.length === 0) return null;
  return (
    <ul className="-mx-4 mt-auto flex flex-col gap-0.5 border-border border-t border-dashed px-4 pt-3 text-sm">
      {signals.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two rules may produce the same text
        <li key={i} className={cn("flex items-start gap-1.5 font-medium", SIGNAL_TONE[s.tone])}>
          <LineIcon name={s.icon} />
          {/* Two lines at most: a follow-up's due date comes last and must not be cut off. */}
          <span className="line-clamp-2 first-letter:uppercase">{s.text}</span>
        </li>
      ))}
    </ul>
  );
}

// Fixed classes per line count (Tailwind only ships class names it can see in the source).
const CLAMP: Record<number, string> = {
  1: "line-clamp-1",
  2: "line-clamp-2",
  3: "line-clamp-3",
  4: "line-clamp-4",
};

/** A quiet paragraph of a text field, cut off after a few lines (e.g. an article's summary). */
function Excerpt({
  element,
  record,
}: {
  element: Extract<ViewElement, { type: "excerpt" }>;
  record: ViewRecord;
}) {
  const value = getField(record.data, element.field);
  if (typeof value !== "string" || value.trim() === "") return null;
  return (
    <p className={cn("max-w-[62ch] text-muted-foreground text-sm leading-6", CLAMP[element.lines ?? 2])}>
      {value}
    </p>
  );
}

/** One card element. */
export function ElementRenderer({ element, record, actions, now, timeZone }: ElementProps) {
  switch (element.type) {
    case "badge_list":
      return <BadgeField value={getField(record.data, element.field)} max={element.max} />;
    case "metric_row":
      return <MetricRow element={element} record={record} />;
    case "field": {
      const value = getField(record.data, element.display.field);
      if (value === undefined || value === null || value === "") return null;
      return (
        <span className="inline-flex min-w-0 items-baseline gap-1 text-sm">
          {element.display.label ? (
            <span className="text-muted-foreground">{element.display.label}</span>
          ) : null}
          <FieldRenderer
            value={value}
            renderer={element.display.renderer}
            display={element.display}
            now={now}
          />
        </span>
      );
    }
    case "excerpt":
      return <Excerpt element={element} record={record} />;
    case "button":
      return <ActionButton element={element} record={record} actions={actions} />;
    case "avatar":
      return <Avatar element={element} record={record} />;
    case "facts":
      return <Facts element={element} record={record} />;
    case "signal":
      return <SignalLine element={element} record={record} now={now} timeZone={timeZone} />;
    default:
      return null;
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
