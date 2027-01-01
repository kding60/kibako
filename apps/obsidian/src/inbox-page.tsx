import { buttonClass, EmptyState, PageHeader, RelativeTime } from "@core/views";
import { cn } from "cn";
import { Menu, Platform, type TFile } from "obsidian";
import { useEffect, useRef } from "react";
import { ROW } from "./home.tsx";
import { Icon } from "./icon.tsx";
import { type Listed, NoteList, type Row } from "./other-view.tsx";
import { Suggestions, waitingTitle } from "./suggestions.tsx";
import { fileHref, type Host } from "./ui.tsx";

/** What waits for the person: what assistants suggested, then the notes with no place yet, the newest on top. */
export function InboxPage({
  host,
  folder,
  list,
  showAll,
}: {
  host: Host;
  /** The inbox as the vault writes it; null without one, and then only suggestions are here. */
  folder: string | null;
  list: Listed;
  showAll: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** The note whose button was pressed last, where it stood, and whether it has left since. */
  const sorted = useRef<{ path: string; at: number; gone: boolean } | null>(null);
  const { rows } = list;
  const { suggestions } = host.store;
  const waiting = suggestions.length;
  const none = list.count + list.archived === 0;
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
    <div
      ref={box}
      tabIndex={-1}
      className="mx-auto max-w-[56rem] px-4 pt-7 pb-16 outline-none sm:px-8 sm:pt-10"
    >
      <PageHeader
        title="Inbox"
        description={
          folder === null || (none && waiting > 0)
            ? "Changes your assistants want to make to your notes. Nothing happens until you say so."
            : waiting > 0
              ? "Changes for you to approve, and notes you haven’t given a place yet."
              : "What you wrote down and haven’t given a place yet."
        }
      >
        {folder === null ? null : (
          <button type="button" onClick={() => host.newIn(folder)} className={buttonClass.outline}>
            New note
          </button>
        )}
      </PageHeader>
      <Suggestions
        host={host}
        items={suggestions}
        title={waitingTitle(waiting)}
        className={none ? "" : "mb-11"}
        onNone={() => {
          const el = box.current;
          (
            el?.querySelector<HTMLElement>("li > a") ??
            el?.querySelector<HTMLElement>("button") ??
            el
          )?.focus();
        }}
      />
      {none && waiting > 0 ? null : folder === null ? (
        <EmptyState title="Nothing is waiting" illustration="caught-up">
          When an assistant wants to change or delete something in a note, it asks here first.
        </EmptyState>
      ) : none ? (
        <EmptyState title="Your inbox is empty" illustration="caught-up">
          Write a note here, or keep one in the folder “{folder}”, until you know where it belongs. When an
          assistant wants to change or delete something in a note, it asks here first.
        </EmptyState>
      ) : (
        <NoteList
          host={host}
          title={list.count > 0 ? "Notes to sort" : "Archived notes"}
          bare={waiting === 0}
          folder={folder}
          list={list}
          showAll={showAll}
        >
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
    <li data-record-id={file.path} className="relative border-rule border-b">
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
