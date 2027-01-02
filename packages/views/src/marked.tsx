// What a suggestion would change, marked where it stands on a note's page.
import { cn } from "cn";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { BlockFrame } from "./blocks/block-frame.tsx";
import { ViewHostContext } from "./host.ts";
import { LineChange } from "./line-change.tsx";
import { markedUp } from "./utils/marks.ts";

/** By the field that shows them. */
export interface PageMarks {
  /** What each value was; null when there was none. `isGone`: there is none any more, and the page has the old one. */
  values: ReadonlyMap<string, { was: string | string[] | null; isGone: boolean }>;
  /** The note's own words, with their heading; null for a section that is not there before or after. */
  sections: ReadonlyMap<string, { before: string | null; after: string | null }>;
}

export const MarksContext = createContext<PageMarks | null>(null);

/** A value with what it was. */
export function MarkedValue({
  field,
  was,
  isGone,
  children,
}: {
  field: string;
  was: string | string[] | null;
  isGone: boolean;
  children: (now?: string | string[]) => ReactNode;
}) {
  return (
    <span data-change={field}>
      {isGone ? (
        <del>{children()}</del>
      ) : (
        <>
          {was === null ? null : <del>{children(was)}</del>} <ins>{children()}</ins>
        </>
      )}
    </span>
  );
}

/** Markdown with what went struck through and what is new underlined. */
export function MarkedText({
  before,
  after,
  className,
}: {
  before: string;
  after: string;
  className?: string;
}) {
  const { Markdown } = useContext(ViewHostContext);
  const pieces = useMemo(() => markedUp(before, after), [before, after]);
  return (
    <div className={cn("space-y-2.5", className)}>
      {pieces.map((piece, at) => {
        if (piece.is === "code")
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces are made anew together
          return <LineChange key={at} before={piece.before} after={piece.after} language={piece.language} />;
        const { is, text } = piece;
        const words = <Markdown value={text} className="prose-measure text-base" />;
        // biome-ignore lint/suspicious/noArrayIndexKey: pieces are made anew together
        if (is === "marked") return <div key={at}>{words}</div>;
        const Tag = is === "gone" ? "del" : "ins";
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces are made anew together
          <Tag key={at} className="ml-0! block w-fit max-w-full">
            {words}
          </Tag>
        );
      })}
    </div>
  );
}

const HEADING = /^##[ \t][^\n]*\n?/;

export function MarkedSection({
  field,
  title,
  level,
  before,
  after,
}: {
  field: string;
  title?: string;
  level?: 2 | 3;
  before: string | null;
  after: string | null;
}) {
  const [was, is] = [before, after].map((text) => HEADING.exec(text ?? "")?.[0].trim());
  // Another heading over the same section is a change too.
  const isNamed = before !== null && after !== null && was !== is;
  const words = (text: string | null) => (isNamed ? (text ?? "") : (text ?? "").replace(HEADING, ""));
  return (
    <div data-change={field}>
      <BlockFrame
        title={isNamed ? undefined : title}
        level={level}
        mark={before === null ? "ins" : after === null ? "del" : undefined}
      >
        <MarkedText before={words(before)} after={words(after)} />
      </BlockFrame>
    </div>
  );
}
