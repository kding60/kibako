// Finding a note in a long collection: narrow it, order it, or let chance choose. Pure.
import { getField } from "./get-field.ts";
import { toFiniteNumber, toStringList } from "./values.ts";
import type { BrowseSpec, FieldRef } from "./view.ts";

/** What the person has chosen above a collection. */
export interface BrowseState {
  /** For a type with a `practice` rating: only what has none yet, or only what has one. */
  seen: "all" | "new" | "seen";
  /** One value per field; a field that is not here lets everything through. */
  filters: Record<FieldRef, string>;
  /** The field to order by; "" is the title. */
  sort: FieldRef;
}

interface Browsable {
  title?: string;
  data: Record<string, unknown>;
}

/** Records under a value they share, or all of them under null. */
export interface Arranged<R> {
  heading: string | null;
  records: R[];
}

export const firstBrowse = (spec: BrowseSpec): BrowseState => ({
  seen: "all",
  filters: {},
  sort: spec.sorts[0]?.field ?? "",
});

/** The type file may have changed since the person chose: what it no longer names is dropped. */
export function currentBrowse(spec: BrowseSpec, state: BrowseState | undefined): BrowseState {
  if (!state) return firstBrowse(spec);
  return {
    seen: spec.practice ? state.seen : "all",
    filters: Object.fromEntries(
      Object.entries(state.filters).filter(([field]) => spec.filters.some((f) => f.field === field)),
    ),
    sort: state.sort === "" || spec.sorts.some((s) => s.field === state.sort) ? state.sort : "",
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
/** In the type file's order when it gives one, else A to Z. */
const inOrder = (order: readonly string[] | undefined) => (a: string, b: string) =>
  order ? order.indexOf(a) - order.indexOf(b) : byText(a, b);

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

/** Records in the chosen order; those without a value come last, and equals go by title. */
export function arrange<R extends Browsable>(
  records: readonly R[],
  spec: BrowseSpec,
  state: BrowseState,
): Arranged<R>[] {
  const sorted = [...records].sort((a, b) => byText(a.title ?? "", b.title ?? ""));
  const sort = spec.sorts.find((s) => s.field === state.sort);
  if (!sort) return [{ heading: null, records: sorted }];
  if (sort.by === "number") {
    const value = (r: R) => toFiniteNumber(getField(r.data, sort.field)) ?? Number.POSITIVE_INFINITY;
    // Infinity - Infinity is not a number.
    return [
      { heading: null, records: sorted.sort((a, b) => (value(a) === value(b) ? 0 : value(a) - value(b))) },
    ];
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
      .sort(([a], [b]) => inOrder(sort.order)(a, b))
      .map(([heading, grouped]) => ({ heading, records: grouped })),
    ...(without.length > 0 ? [{ heading: null, records: without }] : []),
  ];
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
