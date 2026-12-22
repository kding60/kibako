import type { TopicsSpec } from "@core/domain";
import { getField } from "@core/domain/client";
import { humanize, scalarText } from "@/lib/view-utils/format";
import { groupByTopic, type Topic } from "@/lib/view-utils/topics";
import type { CollectionProps } from "./registry";
import { defaultDetailHref, type ViewActions } from "./types";

/**
 * "What does it know about Sarah?" (2026-12-21): a compact index of the records under each thing they are
 * connected to, by pack, then under each tag, then the ones with neither.
 */
export function TopicsView({ records, config, pack, actions, packNames = {} }: CollectionProps<TopicsSpec>) {
  const { packs, tags, rest } = groupByTopic(records, config, pack?.type);
  const order = Object.keys(packNames);
  const rank = (type: string) => (order.includes(type) ? order.indexOf(type) : order.length);
  const sections = [
    ...[...packs]
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([type, topics]) => ({ id: type, title: packNames[type] ?? humanize(type), topics })),
    ...(tags.length > 0 ? [{ id: "tags", title: "Tags", topics: tags }] : []),
    ...(rest.length > 0
      ? [{ id: "rest", title: "Everything else", topics: [{ key: "rest", items: rest }] as Topic[] }]
      : []),
  ];
  return (
    <div className="flex flex-col gap-12">
      {sections.map((s) => (
        <section key={s.id} aria-labelledby={`topics-${s.id}`}>
          <h2 id={`topics-${s.id}`} className="t-section mb-4">
            {s.title}
          </h2>
          <div className="gap-x-10 md:columns-2">
            {s.topics.map((topic) => (
              <TopicGroup key={topic.key} topic={topic} titleField={config.title_field} actions={actions} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TopicGroup({
  topic,
  titleField,
  actions,
}: {
  topic: Topic;
  titleField: string;
  actions?: ViewActions;
}) {
  const href = actions?.detailHref ?? defaultDetailHref;
  return (
    <div className="mb-7 break-inside-avoid">
      {topic.title ? (
        <h3 className="flex items-baseline gap-2 border-foreground/25 border-b pb-1.5 font-semibold">
          {topic.recordId ? (
            <a
              href={defaultDetailHref({ id: topic.recordId })}
              className="min-w-0 truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {topic.title}
            </a>
          ) : (
            <span className="min-w-0 truncate first-letter:uppercase">{topic.title}</span>
          )}
          <span className="tabular font-normal text-muted-foreground text-sm">{topic.items.length}</span>
        </h3>
      ) : null}
      <ul className="divide-y divide-rule border-rule border-b">
        {topic.items.map(({ record, note }) => (
          <li key={record.id} data-record-id={record.id} className="py-2.5">
            <a
              href={href(record)}
              className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {scalarText(getField(record.data, titleField)) ?? record.title ?? "Untitled"}
            </a>
            {note ? (
              <p className="mt-0.5 text-muted-foreground text-sm first-letter:uppercase">{note}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
