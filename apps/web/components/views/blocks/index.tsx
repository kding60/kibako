import { type DetailBlock, getField, type LinkPreviewView } from "@core/domain";
import { normalizeChecklist } from "@/lib/view-utils/checklist";
import { isPresent, toFiniteNumber, toStringList } from "@/lib/view-utils/format";
import type { PatchFieldFn } from "../types";
import { ChecklistBlock } from "./checklist";
import { KeyValueBlock } from "./key-value";
import { LinkPreviewBlock } from "./link-preview";
import type { RefreshPreviewFn } from "./link-preview-controls";
import { LinksBlock, linkItems } from "./links";
import { ListBlock, listItems } from "./list";
import { MarkdownBlock } from "./markdown";
import { NumberedStepsBlock } from "./numbered-steps";
import { SignalsBlock, signalsFor } from "./signals";
import { StatRowBlock } from "./stat-row";
import { TagListBlock } from "./tag-list";
import { TimelineBlock, timelineEntries } from "./timeline";

/**
 * Whether a block has anything to show for this record (the same test each block uses to render
 * nothing). The detail page uses it to collapse a column whose blocks are all empty.
 */
export function blockHasContent(
  block: DetailBlock,
  data: Record<string, unknown>,
  context: { createdAt?: Date | string; now?: Date; timeZone?: string } = {},
): boolean {
  switch (block.type) {
    case "key_value":
      return block.fields.some((f) => isPresent(getField(data, f.field)));
    case "stat_row":
      return block.stats.some((s) => toFiniteNumber(getField(data, s.field)) !== undefined);
    case "tag_list":
    case "numbered_steps":
      return toStringList(getField(data, block.field)).length > 0;
    case "list":
      return listItems(getField(data, block.field), block).length > 0;
    case "checklist":
      return normalizeChecklist(getField(data, block.field), block).length > 0;
    case "timeline":
      // A timeline with an `empty` sentence always shows: the invitation is its content.
      return block.empty !== undefined || timelineEntries(getField(data, block.field), block).length > 0;
    case "signals":
      return signalsFor(block, data, context.createdAt, context.now, context.timeZone).length > 0;
    case "links":
      return linkItems(block, data).length > 0;
    case "link_preview": {
      const value = getField(data, block.field);
      return typeof value === "string" && value.trim() !== "";
    }
    case "markdown": {
      const value = getField(data, block.field);
      return typeof value === "string" && value.trim() !== "";
    }
    default:
      return false;
  }
}

export interface BlockRendererProps {
  block: DetailBlock;
  data: Record<string, unknown>;
  patchField?: PatchFieldFn;
  now?: Date;
  /** The viewer's IANA zone ("today" for signals, due dates and the timeline). */
  timeZone?: string;
  createdAt?: Date | string;
  /** Offered by an empty (or one-entry) timeline, e.g. a button that opens the edit form. */
  addEntry?: React.ReactNode;
  /** Heading level for the block's title (3 under a titled sidebar). */
  level?: 2 | 3;
  /** A stat row laid out for the detail page's strip (compact, inline). */
  inStrip?: boolean;
  /** The stored preview of the record's source link (spec 08); the page never fetches. */
  linkPreview?: LinkPreviewView | null;
  /** Bound "Refresh preview" server action. */
  refreshPreview?: RefreshPreviewFn;
  updatedAt?: Date | string;
}

/** Switch on block.type; unknown types (impossible after Zod validation) render nothing. */
export function BlockRenderer({
  block,
  data,
  patchField,
  now,
  timeZone,
  createdAt,
  addEntry,
  level,
  inStrip,
  linkPreview,
  refreshPreview,
  updatedAt,
}: BlockRendererProps) {
  switch (block.type) {
    case "key_value":
      return <KeyValueBlock block={block} data={data} level={level} now={now} />;
    case "stat_row":
      return <StatRowBlock block={block} data={data} level={level} variant={inStrip ? "strip" : undefined} />;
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
      return (
        <TimelineBlock
          block={block}
          data={data}
          level={level}
          now={now}
          timeZone={timeZone}
          addEntry={addEntry}
        />
      );
    case "markdown":
      return <MarkdownBlock block={block} data={data} level={level} />;
    case "link_preview":
      return (
        <LinkPreviewBlock
          block={block}
          data={data}
          level={level}
          preview={linkPreview}
          refresh={refreshPreview}
          now={now}
          timeZone={timeZone}
          updatedAt={updatedAt}
        />
      );
    case "signals":
      return (
        <SignalsBlock
          block={block}
          data={data}
          level={level}
          createdAt={createdAt}
          now={now}
          timeZone={timeZone}
        />
      );
    case "links":
      return <LinksBlock block={block} data={data} level={level} />;
    default:
      return null;
  }
}
