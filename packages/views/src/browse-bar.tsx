import {
  type BrowseSpec,
  type BrowseState,
  choicesOf,
  countSeen,
  GIVEN,
  isNarrowed,
  narrow,
} from "@core/vault/view";
import { cn } from "cn";
import { ArrowUpDownIcon, ChevronDownIcon, ShuffleIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { buttonClass } from "./chrome/button.ts";
import { Segmented } from "./chrome/segmented.tsx";
import type { ViewRecord } from "./types.ts";
import { humanize } from "./utils/format.ts";

export interface BrowseBarProps {
  spec: BrowseSpec;
  state: BrowseState;
  onChange: (state: BrowseState) => void;
  /** Every record of the collection, chosen or not. */
  records: readonly ViewRecord[];
  /** How many of the type's notes were put away, and how many of those what is chosen would leave. */
  archived: { all: number; left: number };
  /** How many are left. */
  shown: number;
  /** The headings that turn the order round are not there in a narrow pane; a button is. */
  turns?: boolean;
  /** Opens one of those by chance. */
  onPick?: () => void;
  /** Puts the order in the page's header, beside how the collection looks. Without it the order is in the bar. */
  inHeader?: (order: ReactNode) => ReactNode;
}

/** Above a collection: what to show, in which order, and one by chance. */
export function BrowseBar({
  spec,
  state,
  onChange,
  records,
  archived,
  shown,
  turns,
  onPick,
  inHeader,
}: BrowseBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  const filterBy = (field: string, value: string | null) => {
    const { [field]: _, ...others } = state.filters;
    onChange({ ...state, filters: value === null ? others : { ...others, [field]: value } });
  };
  const offered = spec.filters
    .map((filter) => ({ ...filter, choices: choicesOf(records, spec, state, filter) }))
    .filter((f) => f.choices.length > 0);
  const filters = offered.filter((f) => !f.tabs);
  // One tab says nothing, unless it is chosen.
  const tabs = offered.find((f) => f.tabs && (f.choices.length > 1 || state.filters[f.field] !== undefined));
  // What the tabs choose is said by the tabs; the rest of the bar counts within it.
  const { [tabs?.field ?? ""]: tab, ...menus } = state.filters;
  const inTab: BrowseState = {
    ...state,
    seen: "all",
    filters: tabs && tab !== undefined ? { [tabs.field]: tab } : {},
  };
  const seen = countSeen(records, spec, state);
  const order = (
    <>
      {spec.sorts.length > 0 ? (
        <Menu
          label="Sort by"
          order={turns ? "short" : true}
          value={state.sort}
          onChange={(sort) => onChange({ ...state, sort, reverse: false })}
          options={[
            ...(spec.as_given ? [{ value: GIVEN, name: "Default" }] : []),
            ...spec.sorts.map(({ field, label }) => ({ value: field, name: label })),
            { value: "", name: "Name" },
          ]}
        />
      ) : null}
      {turns ? (
        <button
          type="button"
          aria-label="Other way round"
          aria-pressed={state.reverse ?? false}
          onClick={() => onChange({ ...state, reverse: !state.reverse })}
          className={cn(QUIET, "outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden")}
        >
          <ArrowUpDownIcon aria-hidden className="size-4" />
        </button>
      ) : null}
    </>
  );
  const pick = spec.practice && onPick;
  const chooses = tabs !== undefined || filters.length > 0 || spec.practice || archived.all > 0;
  const line = (
    <div
      ref={bar}
      tabIndex={-1}
      className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm outline-none"
    >
      {tabs ? (
        <Segmented
          aria-label={tabs.label}
          className="mr-2 max-w-full flex-wrap"
          value={tab ?? null}
          onChange={(value) => filterBy(tabs.field, value)}
          options={[
            { value: null, count: narrow(records, spec, { ...state, filters: menus }).length },
            ...tabs.choices,
          ].map(({ value, count }) => ({
            value,
            name: (
              <>
                {value === null ? "All" : capital(humanize(value))}{" "}
                <span className="tabular font-normal text-xs max-sm:hidden">{count}</span>
              </>
            ),
          }))}
        />
      ) : null}
      {/* Words on a line, not boxes: what is chosen is the only thing that stands out. */}
      <div className="-ml-2 flex flex-wrap items-center gap-x-1 gap-y-1">
        {spec.practice ? (
          <Menu
            label={spec.practice.label}
            value={state.seen === "all" ? "" : state.seen}
            onChange={(value) =>
              onChange({ ...state, seen: value === "new" || value === "seen" ? value : "all" })
            }
            options={[
              { value: "new", name: "Not seen yet", count: seen.new },
              { value: "seen", name: "Seen before", count: seen.seen },
            ]}
          />
        ) : null}
        {filters.map(({ field, label, ticked, choices }) =>
          ticked ? (
            <button
              key={field}
              type="button"
              aria-pressed={state.filters[field] !== undefined}
              onClick={() => filterBy(field, state.filters[field] === undefined ? "true" : null)}
              className={cn(
                QUIET,
                "outline-none focus-visible:ring-2 focus-visible:ring-ring",
                state.filters[field] !== undefined && CHOSEN,
              )}
            >
              {label}{" "}
              <span className="tabular font-normal text-muted-foreground text-xs">{choices[0]?.count}</span>
            </button>
          ) : (
            <Menu
              key={field}
              label={label}
              value={state.filters[field] ?? ""}
              onChange={(value) => filterBy(field, value === "" ? null : value)}
              options={choices.map(({ value, count }) => ({ value, name: capital(humanize(value)), count }))}
            />
          ),
        )}
        <ArchivedMenu
          {...archived}
          value={state.archived}
          onChange={({ archived }) => onChange({ ...state, archived })}
        />
      </div>
      {isNarrowed({ ...state, filters: menus }) ? (
        <span className="flex items-center gap-3 text-muted-foreground">
          {/* Beside tabs there is no room for it, and the button that was pressed has the number. */}
          <span role="status" className={cn("tabular", tabs && "sr-only")}>
            {shown} of {narrow(records, spec, inTab).length}
          </span>
          <button
            type="button"
            className="link rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              const { archived: _, ...cleared } = inTab;
              onChange(cleared);
              // This button is about to go.
              bar.current?.focus();
            }}
          >
            Show all
          </button>
        </span>
      ) : null}
      {inHeader && !pick ? null : (
        <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 sm:ml-auto", !inHeader && "-ml-2")}>
          {inHeader ? null : order}
          {pick ? (
            <button type="button" className={buttonClass.primary} disabled={shown === 0} onClick={onPick}>
              <ShuffleIcon aria-hidden />
              Pick one at random
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
  // The order keeps its place, and the focus in it, whether or not there is anything to choose below.
  return (
    <>
      {inHeader?.(order)}
      {inHeader && !chooses ? null : line}
    </>
  );
}

const QUIET =
  "relative inline-flex h-10 items-center gap-1.5 rounded-md px-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-8";
const CHOSEN = "bg-foreground/8 font-semibold text-foreground";

const capital = (text: string) => text.charAt(0).toLocaleUpperCase("en-US") + text.slice(1);

/** Whether to show the notes that were put away. Nothing while there are none. */
export function ArchivedMenu({
  all,
  left,
  value,
  onChange,
}: {
  all: number;
  left: number;
  value: BrowseState["archived"];
  onChange: (chosen: Pick<BrowseState, "archived">) => void;
}) {
  if (all === 0) return null;
  return (
    <Menu
      label="Archived"
      none="Hide archived"
      value={value ?? ""}
      onChange={(next) => onChange({ archived: next === "with" || next === "only" ? next : undefined })}
      options={[
        { value: "with", name: "Show archived" },
        { value: "only", name: "Only archived", count: left },
      ]}
    />
  );
}

/** The menu's name until something is chosen in it, then the choice. The browser's own menu lies over it. */
export function Menu({
  label,
  order = false,
  none = "All",
  value,
  onChange,
  options,
}: {
  label: string;
  /** What it is to choose nothing. */
  none?: string;
  /** An order always has a value, and is never "All". "short": there is another button beside it. */
  order?: boolean | "short";
  value: string;
  onChange: (value: string) => void;
  options: { value: string; name: string; count?: number }[];
}) {
  const chosen = options.find((o) => o.value === value)?.name;
  return (
    <span
      className={cn(
        QUIET,
        "max-w-full",
        // Beside a title there is not always room for all of a long name; its menu has it.
        order && (order === "short" ? "max-sm:max-w-24" : "max-sm:max-w-28"),
        "has-[select:focus-visible]:ring-2 has-[select:focus-visible]:ring-ring",
        !order && chosen !== undefined && CHOSEN,
      )}
    >
      <span aria-hidden className={cn("truncate", order && "max-sm:first-letter:uppercase")}>
        {order ? (
          // Where there is little room the menu is "By name".
          <>
            <span className="max-sm:hidden">Sort </span>
            by {chosen?.toLowerCase()}
          </>
        ) : (
          (chosen ?? label)
        )}
      </span>
      <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 opacity-70" />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      >
        {order ? null : <option value="">{none}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.count === undefined ? o.name : `${o.name} (${o.count})`}
          </option>
        ))}
      </select>
    </span>
  );
}
