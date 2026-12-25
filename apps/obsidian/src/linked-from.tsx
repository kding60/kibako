import { buttonClass } from "@core/views";
import { cn } from "cn";
import { useLayoutEffect, useRef } from "react";
import { IconMark, Mark, ROW, Section } from "./home.tsx";
import type { LinkedNote } from "./store.ts";
import { fileHref, type Host, noteHref } from "./ui.tsx";

/** The notes that link to the one above, with what each says about it. Nothing when there are none. */
export function LinkedFrom({
  host,
  items,
  total,
  showAll,
}: {
  host: Host;
  items: LinkedNote[];
  total: number;
  showAll: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** Set by the button: the row that takes the focus once the rest are drawn. */
  const next = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (next.current === null || items.length <= next.current) return;
    box.current?.querySelectorAll<HTMLElement>("li > a")[next.current]?.focus();
    next.current = null;
  }, [items]);
  if (items.length === 0) return null;
  return (
    <div ref={box} className="mt-12">
      <Section title="Linked from">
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
      </Section>
      {total > items.length ? (
        <button
          type="button"
          className={cn(buttonClass.outline, "mt-4")}
          onClick={() => {
            next.current = items.length;
            showAll();
          }}
        >
          Show all {total}
        </button>
      ) : null}
    </div>
  );
}
