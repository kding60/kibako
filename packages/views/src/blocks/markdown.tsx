import { getField, isOwnPlace } from "@core/vault/view";
import { cn } from "cn";
import { PencilLineIcon } from "lucide-react";
import { type ReactNode, useContext } from "react";
import { ViewHostContext } from "../host.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface MarkdownBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; field: string; style?: "note" };
  data: Record<string, unknown>;
}

/**
 * Markdown text. `style: "note"` sets it as the person's own note: a quiet box of the page's own
 * paper, a shade deeper (like "Things to remember"), under a serif italic title with a pencil, so
 * their words read as theirs beside what was gathered for them. Inside that box a rule sets it apart.
 */
export function MarkdownBlock({ block, data, level }: MarkdownBlockProps) {
  const { Markdown } = useContext(ViewHostContext);
  const value = getField(data, block.field);
  if (typeof value !== "string" || value.trim() === "")
    // A heading of the person's own with nothing under it yet.
    return isOwnPlace(block.field) ? (
      <BlockFrame level={level} title={block.title}>
        {null}
      </BlockFrame>
    ) : null;
  if (block.style === "note")
    return (
      <NoteFrame title={block.title} level={level}>
        <Markdown
          value={value}
          className={cn("prose-measure", level === 3 ? "text-sm leading-6" : "text-base leading-7")}
        />
      </NoteFrame>
    );
  return (
    <BlockFrame level={level} title={block.title}>
      <Markdown value={value} className="prose-measure text-base" />
    </BlockFrame>
  );
}

export function NoteFrame({
  title,
  level,
  children,
}: {
  title?: string;
  level?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = level === 3 ? "h3" : "h2";
  return (
    <section
      aria-label={title}
      data-style="note"
      className={cn(
        "min-w-0",
        level === 3 ? "border-rule border-t pt-5" : "rounded-xl bg-foreground/[0.035] px-5 py-4 sm:px-6",
      )}
    >
      {title ? (
        <Heading className="mb-2 flex items-center gap-2 font-heading text-[1.1875rem] text-muted-foreground italic">
          <PencilLineIcon aria-hidden className="size-4 shrink-0" />
          {title}
        </Heading>
      ) : null}
      {children}
    </section>
  );
}
