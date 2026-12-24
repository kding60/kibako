import { getField } from "@core/domain/client";
import { BlockFrame } from "./block-frame.tsx";

export interface ListBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; field: string; label_key?: string; note_key?: string; style?: "quote" };
  data: Record<string, unknown>;
}

export interface ListItem {
  text: string;
  note?: string;
}

/**
 * The list's items: plain strings, or (with `label_key`) objects whose label is the text and whose
 * `note_key` is an optional second line. Blank and malformed entries are skipped.
 */
export function listItems(value: unknown, block: { label_key?: string; note_key?: string }): ListItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ListItem[] => {
    if (block.label_key === undefined) {
      return typeof entry === "string" && entry.trim() !== "" ? [{ text: entry }] : [];
    }
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as Record<string, unknown>;
    const text = record[block.label_key];
    if (typeof text !== "string" || text.trim() === "") return [];
    const note = block.note_key === undefined ? undefined : record[block.note_key];
    return [{ text, note: typeof note === "string" && note.trim() !== "" ? note : undefined }];
  });
}

/**
 * A ruled list (rules between items, no bullets: DESIGN.md "lists are ruled"), e.g. an article's
 * key points. `style: "quote"` sets each item as a quotation with a rule down its left edge, the
 * reader's note (if any) in the quieter voice beneath it.
 */
export function ListBlock({ block, data, level }: ListBlockProps) {
  const items = listItems(getField(data, block.field), block);
  if (items.length === 0) return null;
  const quote = block.style === "quote";
  return (
    <BlockFrame level={level} title={block.title}>
      {/* text-base on the list itself: its 62ch is measured in the items' font, like the markdown block. */}
      <ul className={quote ? "space-y-5" : "max-w-[62ch] divide-y divide-border text-base"}>
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: items are positional
          <li key={i} className={quote ? undefined : "py-2.5 first:pt-0 last:pb-0"}>
            {quote ? (
              <figure className="max-w-[62ch] border-foreground/25 border-l-2 pl-4">
                <blockquote className="font-heading text-[1.0625rem] italic leading-7">
                  {item.text}
                </blockquote>
                {item.note ? (
                  <figcaption className="mt-1.5 text-muted-foreground text-sm">{item.note}</figcaption>
                ) : null}
              </figure>
            ) : (
              <div>
                <p className="text-base leading-7">{item.text}</p>
                {item.note ? <p className="text-muted-foreground text-sm">{item.note}</p> : null}
              </div>
            )}
          </li>
        ))}
      </ul>
    </BlockFrame>
  );
}
