import { getField } from "@core/vault/view";
import { BlockFrame } from "./block-frame.tsx";

export interface ListBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; field: string; style?: "quote" };
  data: Record<string, unknown>;
}

/** The list's items; blank and malformed entries are skipped. */
export function listItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
}

/**
 * A ruled list (rules between items, no bullets: DESIGN.md "lists are ruled"), e.g. an article's
 * key points. `style: "quote"` sets each item as a quotation with a rule down its left edge.
 */
export function ListBlock({ block, data, level }: ListBlockProps) {
  const items = listItems(getField(data, block.field));
  if (items.length === 0) return null;
  const quote = block.style === "quote";
  // Beside the note it is as quiet as the other blocks there.
  const size = level === 3 ? "text-sm leading-6" : "text-base leading-7";
  return (
    <BlockFrame level={level} title={block.title}>
      {/* text-base on the list itself: its measure is counted in the items' font, like the markdown block. */}
      <ul className={quote ? "space-y-5" : "max-w-(--measure) divide-y divide-border text-base"}>
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: items are positional
          <li key={i} data-item={i} className={quote ? undefined : "py-2.5 first:pt-0 last:pb-0"}>
            {quote ? (
              <figure className="max-w-(--measure) border-foreground/25 border-l-2 pl-4">
                <blockquote className="font-heading text-[1.0625rem] italic leading-7">{item}</blockquote>
              </figure>
            ) : (
              <div>
                <p className={size}>{item}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </BlockFrame>
  );
}
