import { type DiffEntry, readPhoto } from "@core/domain";
import { BadgeField } from "@/components/views/fields/badge";
import { cn } from "@/lib/utils";
import { formatDateValue } from "@/lib/view-utils/dates";
import { fieldLabel, pointerLabel } from "@/lib/view-utils/schema-form";

function isScalar(v: unknown): v is string | number | boolean {
  return typeof v === "string" || typeof v === "number" || typeof v === "boolean";
}

/** A stored keyword ("friend", "in_person", "middle eastern"): short, lowercase, no punctuation. */
const KEYWORD = /^[a-z][a-z0-9]*(?:[ _-][a-z0-9]+)*$/;

/**
 * One scalar as the reader would write it: ISO days as dates, enum-like keys without underscores.
 * `label` also capitalises a stored keyword ("friend" → "Friend"), the way chips show it; table
 * cells leave it off so units ("tbsp", "g") stay as written.
 */
function scalar(v: string | number | boolean, label = false): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return String(v);
  if (/^(\d{4}|-)-\d{2}-\d{2}$/.test(v)) return formatDateValue(v, "medium")?.text ?? v;
  if (label && v.length <= 40 && KEYWORD.test(v)) {
    const text = v.replaceAll("_", " ");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  if (/^[a-z]+(_[a-z]+)+$/.test(v)) return v.replaceAll("_", " ");
  return v;
}

/** A list of short labels (tags, interests), as opposed to sentences (steps). */
function isLabelList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((t) => typeof t === "string" && t.length <= 40 && !/[.!?;]\s*$/.test(t))
  );
}

function isFlatObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every(
    (v) => v === null || v === undefined || isScalar(v) || (Array.isArray(v) && v.every(isScalar)),
  );
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (isScalar(v)) return scalar(v);
  return Array.isArray(v)
    ? v
        .filter(isScalar)
        .map((x) => scalar(x))
        .join(", ")
    : "";
}

/** `Label: value, Label: value` for a flat object (one level of scalars / scalar lists). */
function flatObject(value: Record<string, unknown>): string {
  return Object.entries(value)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => `${fieldLabel(k)}: ${cell(v)}`)
    .join(", ");
}

/**
 * Readable text for a value: scalars as is (dates formatted); short scalar lists comma-separated,
 * sentence-like ones one per line; flat objects as `Label: value`; a photo as its description and
 * credit; anything deeper as JSON.
 * Lists of flat objects are drawn as a small table by `Value` instead.
 */
function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  // A photo reads as what it shows and whose it is, not as its path (recipe photos, 2026-12-07).
  const photo = readPhoto(value);
  if (photo) {
    const credit = !photo.credit
      ? ""
      : photo.origin === "source_link"
        ? ` (photo from ${photo.credit.author})`
        : ` (photo: ${photo.credit.author}${photo.credit.license ? `, ${photo.credit.license}` : ""})`;
    return `${photo.alt}${credit}`;
  }
  if (isScalar(value)) return scalar(value, true);
  if (Array.isArray(value)) {
    if (value.every(isScalar)) {
      const items = value.map((v) => scalar(v, isLabelList(value)));
      const sentences = items.some((t) => t.length > 40 || /[.!?;]\s*$/.test(t));
      return items.join(sentences ? "\n" : ", ");
    }
    if (value.every(isFlatObject)) return value.map(flatObject).join("\n");
  }
  return isFlatObject(value) ? flatObject(value) : JSON.stringify(value, null, 1);
}

/** Rows of flat objects (ingredients, touchpoints) as a compact table; columns in first-seen order. */
function RowsTable({ rows }: { rows: Record<string, unknown>[] }) {
  const columns: string[] = [];
  for (const row of rows) {
    for (const [k, v] of Object.entries(row)) {
      if (v !== null && v !== undefined && !columns.includes(k)) columns.push(k);
    }
  }
  return (
    <table className="w-full border-collapse text-left">
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c}
              scope="col"
              className="border-rule border-b py-1 pr-4 font-medium text-muted-foreground text-xs last:pr-0"
            >
              {fieldLabel(c)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id and never reorder
          <tr key={i} className="border-rule border-b last:border-b-0">
            {columns.map((c) => (
              <td
                key={c}
                // Short cells (a date, an amount, a unit) stay on one line; prose wraps.
                className={cn(
                  "tabular py-1.5 pr-4 align-top last:pr-0",
                  cell(row[c]).length <= 16 && "whitespace-nowrap",
                )}
              >
                {cell(row[c])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What was added to the end of a text that otherwise stayed the same, trimmed; else undefined. */
export function appended(before: unknown, after: unknown): string | undefined {
  if (typeof before !== "string" || typeof after !== "string") return undefined;
  const kept = before.trimEnd();
  if (kept === "" || !after.startsWith(kept)) return undefined;
  const added = after.slice(kept.length).trim();
  return added === "" ? undefined : added;
}

function isRows(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.length > 0 && value.every(isFlatObject);
}

/**
 * Field-level before → after list. Values are text (React-escaped), see `show`. `variant="new"`
 * (a suggested new record: every value is new) prints values plainly instead of highlighting each.
 * `order` lists top-level field names in the order to show them (the pack's schema order); fields
 * not named keep their place after the named ones.
 */
export function DiffView({
  diff,
  className,
  variant = "changes",
  order,
  labels,
}: {
  diff: DiffEntry[];
  className?: string;
  variant?: "changes" | "new";
  order?: string[];
  /** Top-level field labels from the pack schema (`fieldLabels`); else derived from the key. */
  labels?: Record<string, string> | undefined;
}) {
  if (diff.length === 0) return <p className="text-muted-foreground">No field changes.</p>;
  const rank = (path: string) => {
    const i = order ? order.indexOf(path.split("/")[1] ?? "") : -1;
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const entries = order ? [...diff].sort((a, b) => rank(a.path) - rank(b.path)) : diff;
  return (
    <dl
      className={cn(
        "grid grid-cols-1 gap-y-1 sm:grid-cols-[minmax(6rem,9rem)_minmax(0,1fr)] sm:gap-x-6 sm:gap-y-2.5 xl:grid-cols-[minmax(7rem,11rem)_minmax(0,1fr)]",
        className,
      )}
    >
      {entries.map((d) => {
        // A replaced photo with the same description would read as no change: name which is which.
        const swapped =
          show(d.before) === show(d.after) &&
          readPhoto(d.before) !== undefined &&
          readPhoto(d.after) !== undefined;
        const before = swapped ? `Earlier photo: ${show(d.before)}` : show(d.before);
        const after = swapped ? `New photo: ${show(d.after)}` : show(d.after);
        const added = appended(d.before, d.after);
        if (added !== undefined && variant === "changes") {
          // Text that only grew (a note added to existing thoughts): the kept text as quiet context,
          // then what is new, instead of striking the whole paragraph and repeating it.
          return (
            <div key={d.path} className="contents">
              <dt className="pt-0.5 text-muted-foreground max-sm:mt-2 max-sm:text-xs">
                {pointerLabel(d.path, labels)}
              </dt>
              <dd className="flex min-w-0 flex-col items-start gap-1">
                <span className="whitespace-pre-wrap [overflow-wrap:anywhere] px-1.5 text-muted-foreground">
                  <span className="sr-only">Kept: </span>
                  {(d.before as string).trimEnd()}
                </span>
                <span className="whitespace-pre-wrap rounded-sm bg-primary/12 [overflow-wrap:anywhere] px-1.5 py-0.5">
                  <span className="sr-only">Added: </span>
                  {added}
                </span>
              </dd>
            </div>
          );
        }
        return (
          <div key={d.path} className="contents">
            <dt className="pt-0.5 text-muted-foreground max-sm:mt-2 max-sm:text-xs">
              {pointerLabel(d.path, labels)}
            </dt>
            <dd className="flex min-w-0 flex-col items-start gap-1">
              {before !== "" ? (
                <span className="whitespace-pre-wrap rounded-sm bg-destructive/8 [overflow-wrap:anywhere] px-1.5 py-0.5 text-foreground/70 line-through decoration-destructive/50">
                  <span className="sr-only">Before: </span>
                  {before}
                </span>
              ) : null}
              {after !== "" ? (
                isRows(d.after) && variant === "new" ? (
                  <div className="w-full max-w-2xl">
                    <span className="sr-only">After: </span>
                    <RowsTable rows={d.after} />
                  </div>
                ) : isLabelList(d.after) && variant === "new" ? (
                  <span className="pt-0.5">
                    <span className="sr-only">After: </span>
                    <BadgeField value={d.after} />
                  </span>
                ) : (
                  <span
                    className={cn(
                      "whitespace-pre-wrap [overflow-wrap:anywhere]",
                      variant === "new" ? "pt-0.5" : "rounded-sm bg-primary/12 px-1.5 py-0.5",
                    )}
                  >
                    <span className="sr-only">After: </span>
                    {after}
                  </span>
                )
              ) : before !== "" ? (
                <span className="text-muted-foreground text-xs">Removed</span>
              ) : (
                <span className="text-muted-foreground text-xs">Empty</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
