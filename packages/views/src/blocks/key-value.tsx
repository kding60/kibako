import type { FieldDisplay } from "@core/domain";
import { getField } from "@core/domain/client";
import { FieldRenderer } from "../fields/field-renderer.tsx";
import { isPresent } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface KeyValueBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; fields: FieldDisplay[] };
  data: Record<string, unknown>;
  now?: Date;
}

/** The row's label: its `labels_by` word for the record's value of that field, else `label`. */
function labelFor(f: FieldDisplay, data: Record<string, unknown>): string {
  if (f.labels_by) {
    const value = getField(data, f.labels_by.field);
    if (typeof value === "string" && Object.hasOwn(f.labels_by.labels, value)) {
      const word = f.labels_by.labels[value];
      if (word) return word;
    }
  }
  return f.label ?? fallbackLabel(f.field);
}

function fallbackLabel(ref: string): string {
  const last = ref.split(".").at(-1) ?? ref;
  const text = last.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Label/value pairs. A field the record does not hold is left out (no row of dashes), and a block
 * with nothing to show renders nothing, like every other block.
 */
export function KeyValueBlock({ block, data, level, now }: KeyValueBlockProps) {
  const rows = block.fields.flatMap((f) => {
    const value = getField(data, f.field);
    return isPresent(value) ? [{ f, value }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <BlockFrame level={level} title={block.title}>
      <dl className="grid grid-cols-[minmax(6.5rem,auto)_1fr] gap-x-5 gap-y-2">
        {rows.map(({ f, value }) => (
          <div key={f.field} className="contents">
            <dt className="text-muted-foreground">{labelFor(f, data)}</dt>
            <dd className="min-w-0">
              <FieldRenderer value={value} renderer={f.renderer} display={f} now={now} />
            </dd>
          </div>
        ))}
      </dl>
    </BlockFrame>
  );
}
