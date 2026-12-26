import type { DetailBlock, SignalClock, StripBlock } from "@core/vault/view";
import { evaluateSignalStrip, getField } from "@core/vault/view";
import type { PatchFieldFn } from "../types.ts";
import { normalizeChecklist } from "../utils/checklist.ts";
import { isPresent, toStringList } from "../utils/format.ts";
import { ChecklistBlock } from "./checklist.tsx";
import { KeyValueBlock } from "./key-value.tsx";
import { ListBlock, listItems } from "./list.tsx";
import { MarkdownBlock } from "./markdown.tsx";
import { NumberedStepsBlock } from "./numbered-steps.tsx";
import { statsOf } from "./stat-row.tsx";
import { TagListBlock } from "./tag-list.tsx";
import { TimelineBlock, timelineEntries } from "./timeline.tsx";

/**
 * Whether a block has anything to show for this record (the same test each block uses to render
 * nothing). The detail page uses it to collapse a column whose blocks are all empty.
 */
export function blockHasContent(block: DetailBlock, data: Record<string, unknown>): boolean {
  switch (block.type) {
    case "key_value":
      return block.fields.some((f) => isPresent(getField(data, f.field)));
    case "tag_list":
    case "numbered_steps":
      return toStringList(getField(data, block.field)).length > 0;
    case "list":
      return listItems(getField(data, block.field)).length > 0;
    case "checklist":
      return normalizeChecklist(getField(data, block.field), block).length > 0;
    case "timeline":
      return timelineEntries(getField(data, block.field), block).length > 0;
    case "markdown": {
      const value = getField(data, block.field);
      return typeof value === "string" && value.trim() !== "";
    }
  }
}

/** The same for the band under the title. */
export function stripHasContent(
  block: StripBlock,
  data: Record<string, unknown>,
  clock: SignalClock,
): boolean {
  // Always: a note without a rating is one to rate, and one without a day is one to plan.
  if (block.type === "practice" || block.type === "days") return true;
  return block.type === "stat_row"
    ? statsOf(block.stats, data).length > 0
    : evaluateSignalStrip(block.rules, { data }, clock).length > 0;
}

export interface BlockRendererProps {
  block: DetailBlock;
  data: Record<string, unknown>;
  patchField?: PatchFieldFn;
  now: Date;
  /** The viewer's IANA zone ("today" for due dates). */
  timeZone: string;
  /** Heading level for the block's title (3 under a titled sidebar). */
  level?: 2 | 3;
}

export function BlockRenderer({ block, data, patchField, now, timeZone, level }: BlockRendererProps) {
  switch (block.type) {
    case "key_value":
      return <KeyValueBlock block={block} data={data} level={level} />;
    case "tag_list":
      return <TagListBlock block={block} data={data} level={level} />;
    case "checklist":
      return (
        <ChecklistBlock
          block={block}
          data={data}
          level={level}
          patchField={patchField}
          now={now}
          timeZone={timeZone}
        />
      );
    case "numbered_steps":
      return <NumberedStepsBlock block={block} data={data} level={level} />;
    case "list":
      return <ListBlock block={block} data={data} level={level} />;
    case "timeline":
      return <TimelineBlock block={block} data={data} level={level} />;
    case "markdown":
      return <MarkdownBlock block={block} data={data} level={level} />;
  }
}
