import { buttonClass, EmptyState, PageHeader, RelativeTime } from "@core/views";
import { cn } from "cn";
import { Menu, Platform, type TFile } from "obsidian";
import { useEffect, useRef } from "react";
import { ROW } from "./home.tsx";
import { Icon } from "./icon.tsx";
import { type Listed, NoteList, type Row } from "./other-view.tsx";
import { fileHref, type Host } from "./ui.tsx";

/** What has no place yet, one list with the newest on top, and how to give each note a place. */
export function InboxPage({
  host,
  folder,
  list,
  showAll,
}: {
  host: Host;
  /** The inbox as the vault writes it. */
  folder: string;
  list: Listed;
  showAll: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** The note whose button was pressed last, where it stood, and whether it has left since. */
  const sorted = useRef<{ path: string; at: number; gone: boolean } | null>(null);
  const { rows } = list;
  // Once it has a place it is gone from here: the note after it takes the keyboard, and after Undo it does itself.
  useEffect(() => {
    const el = box.current;
    const was = sorted.current;
    if (!el || !was) return;
    const now = rows.findIndex((r) => r.file.path === was.path);
    if (now >= 0 !== was.gone) return;
    sorted.current = was.gone ? null : { ...was, gone: true };
    // Unless the person is already somewhere else.
    if (el.ownerDocument.activeElement !== el.ownerDocument.body) return;
    const links = el.querySelectorAll<HTMLElement>("li > a");
    const next = links[Math.min(was.gone ? now : was.at, links.length - 1)];
    (next ?? el.querySelector<HTMLElement>("button"))?.focus();
  }, [rows]);
  return (
    <div ref={box} className="mx-auto max-w-[56rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
      <PageHeader title="Inbox" description="What you wrote down and haven’t given a place yet.">
        <button type="button" onClick={host.newInInbox} className={buttonClass.outline}>
          New note
        </button>
      </PageHeader>
      {list.count + list.archived === 0 ? (
        <EmptyState title="Your inbox is empty" illustration="caught-up">
          Write a note here, or keep one in the folder “{folder}”, until you know where it belongs.
        </EmptyState>
      ) : (
        <NoteList host={host} title="Inbox" bare folder={folder} list={list} showAll={showAll}>
          {rows.map((row, at) => (
            <InboxRow
              key={row.file.path}
              host={host}
              row={row}
              within={row.file.path.split("/").slice(1, -1).join(" / ")}
              sort={(how) => {
                sorted.current = { path: row.file.path, at, gone: false };
                how(row.file);
              }}
            />
          ))}
        </NoteList>
      )}
    </div>
  );
}

function InboxRow({
  host,
  row: { file, line, archived },
  within,
  sort,
}: {
  host: Host;
  row: Row;
  /** The folders in the inbox that it is in, or "". */
  within: string;
  sort: (how: (file: TFile) => void) => void;
}) {
  const changed = new Date(file.stat.mtime);
  const showMenu = (button: HTMLElement) => {
    const { left, bottom } = button.getBoundingClientRect();
    new Menu()
      .addItem((item) =>
        item
          .setTitle("Move to…")
          .setIcon("folder-input")
          .onClick(() => sort(host.moveTo)),
      )
      .addItem((item) =>
        item
          .setTitle("Turn into…")
          .setIcon("replace")
          .onClick(() => sort(host.turnInto)),
      )
      .showAtPosition({ x: left, y: bottom }, button.ownerDocument);
  };
  return (
    <li className="relative border-rule border-b">
      <a href={fileHref(file)} className={cn(ROW, "items-start py-3")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{file.basename}</span>
          {line ? <span className="line-clamp-2 text-muted-foreground text-sm">{line}</span> : null}
          <span className="flex flex-wrap items-center gap-x-3 text-muted-foreground text-xs">
            <RelativeTime value={changed} className="tabular mt-1 sm:hidden" />
            {within ? (
              <span className="mt-1 flex items-center gap-1.5">
                <Icon name="folder" className="[&>svg]:size-3.5" />
                {within}
              </span>
            ) : null}
            {archived ? (
              <span className="mt-1 flex items-center gap-1.5">
                <Icon name="archive" className="[&>svg]:size-3.5" />
                Archived
              </span>
            ) : null}
          </span>
        </span>
        {/* As wide as the buttons that take the date's place, so that no words are under them. */}
        <span
          className={cn(
            "w-8 shrink-0 pt-0.5 text-right text-muted-foreground text-xs",
            Platform.isMobile ? "sm:w-32 sm:pr-10" : "sm:w-52",
          )}
        >
          <RelativeTime value={changed} className="kibako-when tabular whitespace-nowrap max-sm:hidden" />
        </span>
      </a>
      {host.store.types.size === 0 ? null : (
        <>
          {/* Beside the link, not in it. */}
          <span className="kibako-turn pointer-events-none absolute inset-y-0 right-0 flex items-center gap-2 max-sm:hidden">
            <button
              type="button"
              aria-label={`Move ${file.basename} to…`}
              onClick={() => sort(host.moveTo)}
              className={cn(buttonClass.outline, "pointer-events-auto")}
            >
              Move to…
            </button>
            <button
              type="button"
              aria-label={`Turn ${file.basename} into…`}
              onClick={() => sort(host.turnInto)}
              className={cn(buttonClass.outline, "pointer-events-auto")}
            >
              Turn into…
            </button>
          </span>
          <button
            type="button"
            aria-label={`Sort ${file.basename}`}
            aria-haspopup="menu"
            onClick={(event) => showMenu(event.currentTarget)}
            className={cn(
              "absolute top-1.5 -right-2 flex size-10 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              !Platform.isMobile && "sm:hidden",
            )}
          >
            <Icon name="ellipsis" />
          </button>
        </>
      )}
    </li>
  );
}
