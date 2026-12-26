import { buttonClass } from "@core/views";
import { cn } from "cn";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { IconMark, Mark, ROW, Section } from "./home.tsx";
import type { LinkedDay, LinkedNote, Some } from "./store.ts";
import { fileHref, type Host, noteHref } from "./ui.tsx";

/** A list under a note's page, and the button for the rest of it. Nothing when it is empty. */
function Below({
  title,
  count,
  total,
  showAll,
  children,
}: {
  title: string;
  count: number;
  total: number;
  showAll: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** Set by the button: the row that takes the focus once the rest are drawn. */
  const next = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (next.current === null || count <= next.current) return;
    box.current?.querySelectorAll<HTMLElement>("li > a")[next.current]?.focus();
    next.current = null;
  }, [count]);
  if (count === 0) return null;
  return (
    <div ref={box} className="mt-12">
      <Section title={title}>{children}</Section>
      {total > count ? (
        <button
          type="button"
          className={cn(buttonClass.outline, "mt-4")}
          onClick={() => {
            next.current = count;
            showAll();
          }}
        >
          Show all {total}
        </button>
      ) : null}
    </div>
  );
}

/** The notes that link to the one above, with what each says about it; days of the journal have their own list. */
export function LinkedFrom({
  host,
  items,
  total,
  showAll,
}: Some<LinkedNote> & { host: Host; showAll: () => void }) {
  return (
    <Below title="Linked from" count={items.length} total={total} showAll={showAll}>
      {items.map(({ file, note, words }) => (
        <li key={file.path} className="border-rule border-b">
          <a href={note ? noteHref(note.record) : fileHref(file)} className={cn(ROW, "py-2.5")}>
            {note ? <Mark host={host} record={note.record} /> : <IconMark name="file-text" />}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-semibold">{note?.record.title ?? file.basename}</span>
              {words ? <span className="line-clamp-2 text-muted-foreground text-sm">{words}</span> : null}
            </span>
            <span className="hidden w-20 shrink-0 truncate text-right text-muted-foreground text-xs sm:block">
              {note?.type.name ?? host.store.listNameOf(file)}
            </span>
          </a>
        </li>
      ))}
    </Below>
  );
}

const DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * The days of the journal that link to the note above. By themselves and last, since there can be hundreds.
 * Only the dates: never how long ago.
 */
export function InJournal({ items, total, showAll }: Some<LinkedDay> & { showAll: () => void }) {
  return (
    <Below title="In your journal" count={items.length} total={total} showAll={showAll}>
      {items.map(({ day, words }) => (
        <li key={day.file.path} className="border-rule border-b">
          <a
            href={fileHref(day.file)}
            className={cn(ROW, "py-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-0.5 sm:items-baseline")}
          >
            <span className="tabular w-28 shrink-0 text-muted-foreground text-sm">
              {DATE.format(new Date(`${day.date}T00:00:00Z`))}
            </span>
            {words ? <span className="line-clamp-3 min-w-0 sm:flex-1">{words}</span> : null}
          </a>
        </li>
      ))}
    </Below>
  );
}
