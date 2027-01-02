// Lines that are different, one under the other as they are written: what goes after a minus, what comes after a plus,
// and between them what stays. For code, and for what waits for approval.
import { cn } from "cn";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { type ColourRun, ViewHostContext } from "./host.ts";
import { type ChangedRow, changedRows, dedented, piecesOf } from "./utils/line-change.ts";

const SIGN = { kept: "", gone: "−", new: "+" } as const;

/** The colours of a whole version, by line. */
function useColours(code: string, language: string | null) {
  const { colours } = useContext(ViewHostContext);
  const [runs, setRuns] = useState<readonly ColourRun[][]>([]);
  useEffect(() => {
    setRuns([]);
    if (!colours || !language) return;
    let isGone = false;
    colours(code, language).then(
      (found) => {
        if (!isGone) setRuns(found);
      },
      // Without colours it can still be read.
      () => {},
    );
    return () => {
      isGone = true;
    };
  }, [code, language, colours]);
  return runs;
}

function Row({ row, colours }: { row: ChangedRow; colours: readonly ColourRun[] }) {
  const Tag = row.is === "gone" ? "del" : row.is === "new" ? "ins" : "span";
  return (
    <Tag className={cn("line-change-row", row.is === "kept" && "text-muted-foreground")}>
      <span aria-hidden className="line-change-sign">
        {SIGN[row.is]}
      </span>
      <span>
        {piecesOf(row, colours).map(({ from, text, colour, isChanged }) => (
          <span key={from} className={cn(colour, isChanged && "line-change-words") || undefined}>
            {text}
          </span>
        ))}
        {"\n"}
      </span>
    </Tag>
  );
}

export function LineChange({
  before: from,
  after: to,
  language = null,
  brief = false,
  className,
}: {
  before: string;
  after: string;
  /** What code is written in; "" when that is not said, null for words. */
  language?: string | null;
  /** Only what is different, with a line around it, and long lines broken: where there is little room. */
  brief?: boolean;
  className?: string;
}) {
  const [before, after] = useMemo(() => dedented(from, to), [from, to]);
  const rows = useMemo(() => changedRows(before, after, brief), [before, after, brief]);
  const was = useColours(before, language);
  const is = useColours(after, language);
  const isCode = language !== null;
  const Code = isCode ? "code" : "span";
  return (
    <div
      className={cn(
        "line-change",
        brief && "line-change-brief",
        isCode && "markdown-rendered prose-note",
        className,
      )}
    >
      <pre className={isCode ? undefined : "font-sans"}>
        <Code className="block">
          <span className="line-change-rows">
            {rows.map((row, n) =>
              row === null ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are made anew together
                <span key={`gap ${n}`} className="line-change-row text-muted-foreground">
                  <span />
                  <span>⋯{"\n"}</span>
                </span>
              ) : (
                <Row
                  key={`${row.is} ${row.at}`}
                  row={row}
                  colours={(row.is === "gone" ? was : is)[row.at] ?? []}
                />
              ),
            )}
          </span>
        </Code>
      </pre>
    </div>
  );
}
