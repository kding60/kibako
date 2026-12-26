import { getField } from "@core/vault/view";
import { BadgeField } from "../fields/badge.tsx";
import { Editable } from "../fields/edit.tsx";
import { toStringList } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface TagListBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; field: string };
  data: Record<string, unknown>;
}

export function TagListBlock({ block, data, level }: TagListBlockProps) {
  const value = getField(data, block.field);
  if (toStringList(value).length === 0) return null;
  return (
    <BlockFrame level={level} title={block.title}>
      <Editable field={block.field}>{(now) => <BadgeField value={now ?? value} />}</Editable>
    </BlockFrame>
  );
}
