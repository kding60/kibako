import { cn } from "cn";
import { memo } from "react";
import { type Block, blocksOf, type Item, type Span } from "./answer-text.ts";

const Spans = ({ spans }: { spans: Span[] }) =>
  // biome-ignore lint/suspicious/noArrayIndexKey: words are only ever added at the end
  spans.map((span, at) => <Words key={at} span={span} />);

const hostOf = (href: string) => href.replace(/^https?:\/\/|[/?#].*$/g, "");

function Words({ span }: { span: Span }) {
  switch (span.kind) {
    case "text":
      return span.text;
    case "code":
      return <code>{span.text}</code>;
    case "strong":
      return (
        <strong>
          <Spans spans={span.spans} />
        </strong>
      );
    case "em":
      return (
        <em>
          <Spans spans={span.spans} />
        </em>
      );
    case "note":
      return (
        <a className="internal-link" data-href={span.to} href={span.to}>
          {span.text}
        </a>
      );
    case "link":
      return (
        // Where it goes is always there to see: these words can come out of a note.
        <a href={span.href} title={span.href} target="_blank" rel="noopener noreferrer nofollow">
          {span.text}
          {span.text.includes(hostOf(span.href)) ? null : ` (${hostOf(span.href)})`}
        </a>
      );
  }
}

const DEPTH = ["", "ml-4", "ml-8", "ml-12"];

function List({ items }: { items: Item[] }) {
  return (
    <ul className="list-none space-y-1 p-0!">
      {items.map((item, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: items are only ever added at the end
        <li key={at} className={cn("m-0 flex gap-2", DEPTH[item.depth])}>
          <span className="tabular min-w-3 shrink-0 text-muted-foreground">
            {item.number === null ? "•" : `${item.number}.`}
          </span>
          <span className="min-w-0">
            <Spans spans={item.spans} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Drawn({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p className="whitespace-pre-line">
          <Spans spans={block.spans} />
        </p>
      );
    case "heading":
      return (
        <p className="font-semibold">
          <Spans spans={block.spans} />
        </p>
      );
    case "code":
      return (
        <pre>
          <code>{block.text}</code>
        </pre>
      );
    case "list":
      return <List items={block.items} />;
    case "rule":
      return <hr className="border-rule" />;
    case "table": {
      const [head = [], ...rows] = block.rows;
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {head.map((cell, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns have no other name
                  <th key={at} className="border-rule border-b py-1 pr-3 font-semibold">
                    <Spans spans={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are only ever added at the end
                <tr key={at}>
                  {row.map((cell, column) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns have no other name
                    <td key={column} className="border-rule border-b py-1 pr-3 align-top">
                      <Spans spans={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
  }
}

export const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="kibako-answer prose-note">
      {blocksOf(text).map((block, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks are only ever added at the end
        <Drawn key={at} block={block} />
      ))}
    </div>
  );
});
