// Client-side ordering for collection views. Missing values always sort last.
import { getField } from "@core/domain/client";
import type { ViewRecord } from "@/components/views/types";
import { dateSortKey } from "./dates";

function sortable(value: unknown): string | number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    if (value.trim() === "") return undefined;
    const d = /^\d{4}-\d{2}-\d{2}/.test(value) ? dateSortKey(value) : undefined;
    return d ?? value.toLocaleLowerCase();
  }
  if (Array.isArray(value)) {
    const s = value.filter((v) => typeof v === "string").join(", ");
    return s === "" ? undefined : s.toLocaleLowerCase();
  }
  return undefined;
}

/** Ascending comparison; undefined/empty values last regardless of direction is handled by callers. */
export function compareValues(a: unknown, b: unknown): number {
  const x = sortable(a);
  const y = sortable(b);
  if (x === undefined && y === undefined) return 0;
  if (x === undefined) return 1;
  if (y === undefined) return -1;
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y), "en", { numeric: true });
}

export type SortSpec = { field: string; dir: "asc" | "desc" };

function valueFor(record: ViewRecord, field: string): unknown {
  if (field === "updated_at") return record.updatedAt ? new Date(record.updatedAt) : undefined;
  if (field === "created_at") return record.createdAt ? new Date(record.createdAt) : undefined;
  return getField(record.data, field);
}

/** Stable sort by a field ref or updated_at/created_at; missing values last in both directions. */
export function sortRecords<T extends ViewRecord>(records: readonly T[], sort: SortSpec | undefined): T[] {
  const spec = sort ?? { field: "updated_at", dir: "desc" };
  return records
    .map((r, i) => ({ r, i, v: valueFor(r, spec.field) }))
    .sort((a, b) => {
      const aMissing = sortable(a.v) === undefined;
      const bMissing = sortable(b.v) === undefined;
      if (aMissing || bMissing) return aMissing === bMissing ? a.i - b.i : aMissing ? 1 : -1;
      const c = compareValues(a.v, b.v);
      return (spec.dir === "desc" ? -c : c) || a.i - b.i;
    })
    .map(({ r }) => r);
}
