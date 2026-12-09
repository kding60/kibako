import { type FieldDisplay, getField } from "@core/domain";
import { isPresent } from "@/lib/view-utils/format";
import { FieldRenderer } from "../fields/field-renderer";
import { BlockFrame } from "./block-frame";

export interface KeyValueBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; fields: FieldDisplay[] };
  data: Record<string, unknown>;
  now?: Date;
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
            <dt className="text-muted-foreground">{f.label ?? fallbackLabel(f.field)}</dt>
            <dd className="min-w-0">
              <FieldRenderer value={value} renderer={f.renderer} display={f} now={now} />
            </dd>
          </div>
        ))}
      </dl>
    </BlockFrame>
  );
}
