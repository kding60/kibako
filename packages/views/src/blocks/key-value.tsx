import type { FieldDisplay } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { useContext } from "react";
import { Editable, EditsContext } from "../fields/edit.tsx";
import { FieldRenderer } from "../fields/field-renderer.tsx";
import { humanize, isPresent } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface KeyValueBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; fields: FieldDisplay[] };
  data: Record<string, unknown>;
}

/**
 * Label/value pairs. A field the record does not hold is left out (no row of dashes), and a block
 * with nothing to show renders nothing, like every other block.
 */
export function KeyValueBlock({ block, data, level }: KeyValueBlockProps) {
  const edits = useContext(EditsContext);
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
            <dt className="text-muted-foreground">{f.label}</dt>
            <dd className="min-w-0 has-[form]:col-span-2">
              <Editable field={f.field}>
                {(now) =>
                  edits?.of.get(f.field)?.kind === "choice" ? (
                    // One of the type's own words, written as in its menu.
                    <span className="inline-block first-letter:uppercase">
                      {humanize(String(now ?? value))}
                    </span>
                  ) : (
                    <FieldRenderer value={now ?? value} renderer={f.renderer} display={f} />
                  )
                }
              </Editable>
            </dd>
          </div>
        ))}
      </dl>
    </BlockFrame>
  );
}
