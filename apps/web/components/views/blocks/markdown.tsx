import { getField } from "@core/domain";
import { MarkdownField } from "../fields/markdown";
import { BlockFrame } from "./block-frame";

export interface MarkdownBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; field: string; style?: "note" };
  data: Record<string, unknown>;
}

/**
 * Markdown text. `style: "note"` sets it as the person's own note: butter card stock ruled at the
 * text's line height, the title in the serif italic (the dashboard's "note in the margin" voice).
 */
export function MarkdownBlock({ block, data, level }: MarkdownBlockProps) {
  const value = getField(data, block.field);
  if (typeof value !== "string" || value.trim() === "") return null;
  if (block.style === "note") {
    const Heading = level === 3 ? "h3" : "h2";
    return (
      <section
        aria-label={block.title}
        className="note-card min-w-0 rounded-lg px-5 pt-3 pb-[calc(var(--note-line)-0.25rem)] shadow-(--shadow-card)"
      >
        {block.title ? (
          <Heading className="font-heading text-[1.1875rem] italic">{block.title}</Heading>
        ) : null}
        <MarkdownField value={value} className="max-w-[62ch] text-base leading-(--note-line)" />
      </section>
    );
  }
  return (
    <BlockFrame level={level} title={block.title}>
      <MarkdownField value={value} className="max-w-[62ch] text-base" />
    </BlockFrame>
  );
}
