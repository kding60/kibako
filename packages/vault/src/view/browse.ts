// Finding a note in a long collection: narrow it, order it, or let chance choose. Pure.
import { getField } from "./get-field.ts";
import { isPlainObject } from "./json.ts";
import { parseDay } from "./signals.ts";
import { toFiniteNumber, toStringList } from "./values.ts";
import type { BrowseSpec, CollectionSpec, FieldRef, Figure } from "./view.ts";

/** What the person has chosen above a collection. */
export interface BrowseState {
  /** For a type with a `practice` rating: only what has none yet, or only what has one. */
  seen: "all" | "new" | "seen";
  /** One value per field; a field that is not here lets everything through. */
  filters: Record<FieldRef, string>;
  /** The field to order by; "" is the title, and GIVEN the order they came in. */
  sort: FieldRef;
  /** The other way round. */
  reverse?: boolean;
  /** Notes that were put away: beside the others, or by themselves. Without it they are left out. */
  archived?: "with" | "only";
}

/** Not a field: those start with "data.". */
export const GIVEN = "given";

interface Browsable {
  title?: string;
  data: Record<string, unknown>;
}

export const isArchived = (record: Browsable): boolean => record.data.archived === true;

/** What there is to narrow. With none put away there is nothing to choose, whatever was chosen before. */
export function inView<R extends Browsable>(
  records: readonly R[],
  archived: BrowseState["archived"],
): readonly R[] {
  if (archived === "with" || !records.some(isArchived)) return records;
  return records.filter((r) => isArchived(r) === (archived === "only"));
}

/** Records under a value they share, or all of them under null. */
export interface Arranged<R> {
  heading: string | null;
  records: R[];
}

export const firstBrowse = (spec: BrowseSpec): BrowseState => ({
  seen: "all",
  filters: {},
  sort: spec.as_given ? GIVEN : spec.by_name ? "" : (spec.sorts[0]?.field ?? ""),
});

/** The type file may have changed since the person chose: what it no longer names is dropped. */
export function currentBrowse(spec: BrowseSpec, state: BrowseState | undefined): BrowseState {
  if (!state) return firstBrowse(spec);
  const known =
    state.sort === "" ||
    (state.sort === GIVEN && spec.as_given) ||
    spec.sorts.some((s) => s.field === state.sort);
  return {
    seen: spec.practice ? state.seen : "all",
    filters: Object.fromEntries(
      Object.entries(state.filters).filter(([field]) => spec.filters.some((f) => f.field === field)),
    ),
    sort: known ? state.sort : spec.as_given ? GIVEN : "",
    ...(known && state.reverse ? { reverse: true } : {}),
    ...(state.archived ? { archived: state.archived } : {}),
  };
}

export const isNarrowed = (state: BrowseState): boolean =>
  state.seen !== "all" || Object.keys(state.filters).length > 0;

const isNew = (record: Browsable, practice: FieldRef) =>
  toFiniteNumber(getField(record.data, practice)) === undefined;

function matches(
  record: Browsable,
  spec: BrowseSpec,
  state: BrowseState,
  except?: FieldRef | "seen",
): boolean {
  if (spec.practice && state.seen !== "all" && except !== "seen") {
    if (isNew(record, spec.practice.field) !== (state.seen === "new")) return false;
  }
  return Object.entries(state.filters).every(
    ([field, value]) => field === except || toStringList(getField(record.data, field)).includes(value),
  );
}

export const narrow = <R extends Browsable>(
  records: readonly R[],
  spec: BrowseSpec,
  state: BrowseState,
): R[] => records.filter((r) => matches(r, spec, state));

/** How many there would be of each, with everything else chosen as it is. */
export function countSeen(records: readonly Browsable[], spec: BrowseSpec, state: BrowseState) {
  const { practice } = spec;
  const rest = practice ? records.filter((r) => matches(r, spec, state, "seen")) : [];
  const fresh = practice ? rest.filter((r) => isNew(r, practice.field)).length : 0;
  return { new: fresh, seen: rest.length - fresh };
}

const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true });
/** In the type file's order when it gives one, with what is not in it last; else A to Z. */
const inOrder = (order: readonly string[] | undefined) => (a: string, b: string) => {
  const at = (value: string) => (order?.includes(value) ? order.indexOf(value) : Number.POSITIVE_INFINITY);
  return at(a) === at(b) ? byText(a, b) : at(a) - at(b);
};

/** The values a filter offers, with how many notes each would leave. */
export function choicesOf(
  records: readonly Browsable[],
  spec: BrowseSpec,
  state: BrowseState,
  filter: BrowseSpec["filters"][number],
): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  const chosen = state.filters[filter.field];
  if (chosen !== undefined) counts.set(chosen, 0);
  if (filter.ticked) counts.set("true", 0);
  for (const record of records) {
    const counted = matches(record, spec, state, filter.field) ? 1 : 0;
    for (const value of new Set(toStringList(getField(record.data, filter.field))))
      if (!filter.ticked || value === "true") counts.set(value, (counts.get(value) ?? 0) + counted);
  }
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => inOrder(filter.order)(a.value, b.value));
}

/** The day of the newest entry of a log, as a day number. */
export function lastDay(log: unknown): number | undefined {
  if (!Array.isArray(log)) return undefined;
  const days = log.flatMap((entry) => {
    const date = isPlainObject(entry) ? parseDay(entry.date) : undefined;
    return date?.kind === "date" ? date.day : [];
  });
  return days.length > 0 ? days.reduce((a, b) => Math.max(a, b)) : undefined;
}

/** Records in the chosen order; those without a value come last either way, and equals go by title. */
export function arrange<R extends Browsable>(
  records: readonly R[],
  spec: BrowseSpec,
  state: BrowseState,
): Arranged<R>[] {
  if (state.sort === GIVEN) return [{ heading: null, records: [...records] }];
  const sorted = [...records].sort((a, b) => byText(a.title ?? "", b.title ?? ""));
  const sort = spec.sorts.find((s) => s.field === state.sort);
  if (!sort) return [{ heading: null, records: state.reverse ? sorted.reverse() : sorted }];
  if (sort.by !== "value") {
    const down = (sort.high_first ?? false) !== (state.reverse ?? false);
    const read = sort.by === "last" ? lastDay : toFiniteNumber;
    const value = (r: R) => read(getField(r.data, sort.field));
    const has = (r: R) => value(r) !== undefined;
    const valued = sorted.filter(has).sort((a, b) => ((value(a) ?? 0) - (value(b) ?? 0)) * (down ? -1 : 1));
    return [{ heading: null, records: [...valued, ...sorted.filter((r) => !has(r))] }];
  }
  const groups = new Map<string, R[]>();
  const without: R[] = [];
  for (const record of sorted) {
    const [value] = toStringList(getField(record.data, sort.field));
    if (value === undefined) without.push(record);
    else groups.set(value, [...(groups.get(value) ?? []), record]);
  }
  return [
    ...[...groups]
      .sort(([a], [b]) => inOrder(sort.order)(a, b) * (state.reverse ? -1 : 1))
      .map(([heading, grouped]) => ({ heading, records: grouped })),
    ...(without.length > 0 ? [{ heading: null, records: without }] : []),
  ];
}

type Compared = Pick<CollectionSpec, "table" | "browse">;

/** What a column says: its value, and the values in the line under it. */
const saidIn = ({ field, note }: Figure): FieldRef[] => [
  field,
  ...(note ?? []).flatMap((part) => (typeof part === "string" ? [] : [part.field])),
];

/** The fields a table shows or is ordered by, and the logs a collection is ordered by, that no note has a value for. */
export function emptyFields({ table, browse }: Compared, records: readonly Browsable[]): FieldRef[] {
  const sorts = browse?.sorts ?? [];
  const logs = new Set(sorts.flatMap((s) => (s.by === "last" ? s.field : [])));
  if (records.length === 0 || (!table && logs.size === 0)) return [];
  const asked = new Set(table ? [...table.columns.flatMap(saidIn), ...sorts.map((s) => s.field)] : logs);
  const says = (value: unknown, field: FieldRef) =>
    logs.has(field) ? lastDay(value) !== undefined : toStringList(value).length > 0;
  return [...asked].filter((f) => !records.some((r) => says(getField(r.data, f), f)));
}

/** The table without the columns that would say nothing, and no ordering by what no note has. */
export function withoutEmpty(spec: Compared, empty: readonly FieldRef[]): Compared {
  const { table, browse } = spec;
  if (empty.length === 0) return spec;
  const sorts = browse?.sorts.filter((s) => !empty.includes(s.field)) ?? [];
  return {
    ...(table
      ? {
          table: {
            ...table,
            columns: table.columns.filter((c) => saidIn(c).some((f) => !empty.includes(f))),
          },
        }
      : {}),
    // With nothing to choose there is nothing to stand above the notes.
    ...(browse && !(browse.as_given && sorts.length === 0) ? { browse: { ...browse, sorts } } : {}),
  };
}

/** One of them by chance, and not `last` unless it is the only one. `chance` is from 0 up to 1. */
export function pickOne<R extends { id: string }>(
  records: readonly R[],
  last: string | null,
  chance: () => number = Math.random,
): R | null {
  const others = records.filter((r) => r.id !== last);
  const from = others.length > 0 ? others : records;
  return from[Math.floor(chance() * from.length)] ?? null;
}
