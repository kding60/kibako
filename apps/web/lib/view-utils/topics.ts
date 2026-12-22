// Connected records in collection views (2026-12-21): which views show them, and the "topics" layout's
// grouping of records by what they are about.
import type { CollectionSpec, TopicsSpec } from "@core/domain";
import { getField, RELATED_FIELD } from "@core/domain/client";
import type { ViewRecord } from "@/components/views/types";
import { humanize, toStringList } from "./format";

/** The field every pack keeps its links in; as a table column it lists the connected records by name. */
export const isConnectionsField = (ref: string): boolean => ref === `data.${RELATED_FIELD}`;

/** Whether this layout needs each record's connections read for it. */
export function showsConnections(collection: CollectionSpec, layout: CollectionSpec["default_layout"]) {
  if (layout === "topics") return true;
  if (layout === "table") return !!collection.table?.columns.some((c) => isConnectionsField(c.field));
  return layout === "cards" && !!collection.cards?.body.some((el) => el.type === "connections");
}

export interface TopicItem {
  record: ViewRecord;
  /** How this record is connected to the topic ("coming too"). */
  note: string | null;
}

export interface Topic {
  key: string;
  title?: string;
  /** The connected record this topic is; absent for a tag. */
  recordId?: string;
  items: TopicItem[];
}

/** The topics with the most records first, then by name. */
const byWeight = (a: Topic, b: Topic) =>
  b.items.length - a.items.length || (a.title ?? "").localeCompare(b.title ?? "", "en", { numeric: true });

/**
 * A record is listed under every topic it has. Links between two records of `ownPack` are not topics:
 * each would list the other. A record with no topic at all goes to `rest`.
 */
export function groupByTopic(records: readonly ViewRecord[], spec: TopicsSpec, ownPack?: string) {
  const linked = new Map<string, Topic & { packType: string }>();
  const tagged = new Map<string, Topic>();
  const rest: TopicItem[] = [];
  for (const record of records) {
    const connections = (record.connections ?? []).filter((c) => c.packType !== ownPack);
    for (const c of connections) {
      const topic = linked.get(c.id) ?? {
        key: c.id,
        title: c.title,
        recordId: c.id,
        packType: c.packType,
        items: [],
      };
      topic.items.push({ record, note: c.note });
      linked.set(c.id, topic);
    }
    const tags = new Set(spec.tags_field ? toStringList(getField(record.data, spec.tags_field)) : []);
    for (const tag of tags) {
      const topic = tagged.get(tag) ?? { key: tag, title: humanize(tag), items: [] };
      topic.items.push({ record, note: null });
      tagged.set(tag, topic);
    }
    if (connections.length === 0 && tags.size === 0) rest.push({ record, note: null });
  }
  const packs = new Map<string, Topic[]>();
  for (const { packType, ...topic } of [...linked.values()].sort(byWeight)) {
    packs.set(packType, [...(packs.get(packType) ?? []), topic]);
  }
  return { packs, tags: [...tagged.values()].sort(byWeight), rest };
}
