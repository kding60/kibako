import type { DetailBlock, SignalClock, StripBlock } from "@core/vault/view";
import { evaluateSignalStrip, getField, isOwnPlace, todayNumber } from "@core/vault/view";
import { useContext } from "react";
import { isoDay } from "../fields/review.tsx";
import { MarkedSection, MarksContext } from "../marked.tsx";
import type { PatchFieldFn } from "../types.ts";
import { normalizeChecklist } from "../utils/checklist.ts";
import { isPresent, toStringList } from "../utils/format.ts";
import { SectionEditor, Writable, WritingContext } from "../write.tsx";
import { BlockFrame } from "./block-frame.tsx";
import { ChecklistBlock } from "./checklist.tsx";
import { KeyValueBlock } from "./key-value.tsx";
import { ListBlock, listItems } from "./list.tsx";
import { MarkdownBlock, NoteFrame } from "./markdown.tsx";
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
      // A heading of the person's own is there to be written under.
      return (typeof value === "string" && value.trim() !== "") || (isOwnPlace(block.field) && !!block.title);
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

/** The words of a block, which can be written where they stand; a block of fields sets each on its own. */
export function BlockRenderer(props: BlockRendererProps) {
  const { block, now, timeZone, level } = props;
  const writing = useContext(WritingContext);
  const marks = useContext(MarksContext);
  const open = writing?.open;
  if (block.type === "key_value" || block.type === "tag_list") return <Drawn {...props} />;
  const marked = marks?.sections.get(block.field);
  if (marked) return <MarkedSection field={block.field} title={block.title} level={level} {...marked} />;
  const label = block.title ?? "opening words";
  if (open?.field !== block.field)
    return (
      <Writable block={block} field={block.field} label={label}>
        <Drawn {...props} />
      </Writable>
    );
  // The heading is written with what is under it. What a note doesn't have yet is written under the type's.
  const heading = /^##\s+(.*)/.exec(writing?.source[block.field] ?? "")?.[1];
  const title = isOwnPlace(block.field) || heading !== undefined ? undefined : block.title;
  const editor = (
    <SectionEditor
      // Another section may have taken the name of the one before.
      key={open.key}
      block={block}
      field={block.field}
      label={label}
      level={level}
      today={isoDay(todayNumber({ now, timeZone }))}
    />
  );
  if (block.type === "markdown" && block.style === "note")
    return (
      <NoteFrame title={title} level={level}>
        {editor}
      </NoteFrame>
    );
  if (block.type === "checklist")
    return (
      <ChecklistBlock
        {...props}
        block={block}
        editor={editor}
        heading={title ? undefined : (heading ?? block.title ?? "")}
      />
    );
  return (
    <BlockFrame level={level} title={title}>
      {editor}
    </BlockFrame>
  );
}

function Drawn({ block, data, patchField, now, timeZone, level }: BlockRendererProps) {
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
