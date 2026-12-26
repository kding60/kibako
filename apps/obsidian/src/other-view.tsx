import { buttonClass, EmptyState, PageHeader, RelativeTime } from "@core/views";
import { cn } from "cn";
import type { TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { type ReactNode, useEffect, useRef } from "react";
import { folderOfCategory, isCategory, placeOfNote } from "./categories.ts";
import { ROW, Section } from "./home.tsx";
import { Icon } from "./icon.tsx";
import { InboxPage } from "./inbox-page.tsx";
import { byFolder, isInbox, topFolder } from "./other-notes.ts";
import { ReactView } from "./react-view.tsx";
import type { Store } from "./store.ts";
import { categoryHref, collectionHref, fileHref, type Host, OTHER_HREF } from "./ui.tsx";

export const OTHER_VIEW = "kibako-other";
/** Of each folder, until the person asks for the rest: a daily-notes folder can hold years. */
export const SHOWN = 8;
/** The same on a page of one list: a category's notes, which "All 12 notes" leads to, and the inbox. */
const SHOWN_ON_PAGE = 50;
const ANY_OF = new Intl.ListFormat("en-US", { type: "disjunction" });

export interface Row {
  file: TFile;
  /** Its first words. */
  line: string;
  archived: boolean;
}

export const rowsOf = (
  store: Store,
  files: readonly TFile[],
  wordsOf = (file: TFile) => store.lineOf(file),
): Promise<Row[]> =>
  Promise.all(
    files.map(async (file) => ({
      file,
      line: await wordsOf(file),
      archived: store.isArchived(file),
    })),
  );

/** What a list of notes shows, and how many there are to show. */
export interface Listed {
  rows: Row[];
  /** Without the archived ones. */
  count: number;
  archived: number;
}

/** The first `shown` of these notes, or all of them: only then with those the person has put away, at the end. */
export async function listOf(
  store: Store,
  files: readonly TFile[],
  shown: number,
  all: boolean,
  wordsOf?: (file: TFile) => Promise<string>,
): Promise<Listed> {
  const here = files.filter((f) => !store.isArchived(f));
  const away = files.filter((f) => store.isArchived(f));
  const rows = await rowsOf(store, all ? [...here, ...away] : here.slice(0, shown), wordsOf);
  return { rows, count: here.length, archived: away.length };
}

/** The notes that are in no collection, by folder: those in no category, or of one folder or one category. */
export class OtherView extends ReactView {
  override navigation = true;
  /** A folder at the top of the vault, or "" for every note. */
  folder = "";
  /** The category whose notes these are, or "". */
  category = "";
  /** Draws the sidebar's highlight again too: going Back between folders is not an event of Obsidian's. */
  private moved: () => Promise<void>;
  private opened = new Set<string>();

  constructor(leaf: WorkspaceLeaf, host: () => Host, moved: () => Promise<void>) {
    super(leaf, host);
    this.moved = moved;
  }

  getViewType(): string {
    return OTHER_VIEW;
  }

  getDisplayText(): string {
    return this.category
      ? `${this.category} notes`
      : isInbox(this.folder)
        ? "Inbox"
        : this.folder || "Other notes";
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), folder: this.folder, category: this.category };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const { folder, category } = (state ?? {}) as { folder?: unknown; category?: unknown };
    const nextFolder = typeof folder === "string" ? folder : "";
    const nextCategory = typeof category === "string" ? category : "";
    // So that Back returns to the notes the person came from.
    if (nextFolder !== this.folder || nextCategory !== this.category) result.history = true;
    this.folder = nextFolder;
    this.category = nextCategory;
    await super.setState(state, result);
    // Obsidian wrote the bar above the page before it knew which notes these are.
    this.containerEl.querySelector(".view-header-title")?.setText(this.getDisplayText());
    await this.moved();
  }

  override getIcon(): string {
    return isInbox(this.folder) ? "inbox" : this.folder ? "folder" : "files";
  }

  protected async draw(host: Host): Promise<ReactNode> {
    const inboxFolder = host.store.inboxFolder();
    // The tab can be older than the way the folder is written now.
    const only = (isInbox(this.folder) && inboxFolder) || this.folder;
    const { categories, inbox, others } = host.store.listing(true);
    if (!this.category && only !== "" && only === inboxFolder) {
      const newest = [...inbox].sort((a, b) => b.stat.mtime - a.stat.mtime);
      return (
        <InboxPage
          host={host}
          folder={only}
          list={
            await listOf(host.store, newest, SHOWN_ON_PAGE, this.opened.has(only), (file) =>
              host.store.openingOf(file),
            )
          }
          showAll={() => {
            this.opened.add(only);
            void this.refresh();
          }}
        />
      );
    }
    const inFolder = isInbox(only) ? inbox : others.filter((f) => only === "" || topFolder(f.path) === only);
    // A tab left open on a folder that has since become a category's shows the category's notes.
    const place = only && inFolder.length === 0 ? placeOfNote(`${only}/`, host.store.typesByName()) : null;
    /** The same, for a folder that a type has now. */
    const type =
      place && "type" in place && host.store.notesBeside(place.type).length > 0 ? place.type : null;
    const name = this.category || (place && "category" in place ? place.category : null);
    const category = name ? (categories.find((c) => isCategory(c.name, name)) ?? { name, notes: [] }) : null;
    const home = category && folderOfCategory(category.name, host.store.typesByName());
    const files = category?.notes ?? inFolder;
    const grouped = byFolder(files);
    const first = grouped[0]?.path ?? "";
    /** The folder this page is about: the one chosen, or the one that holds all of a category's notes. */
    const top = category && grouped.every((g) => `${g.path}/`.startsWith(`${first}/`)) ? first : only;
    /** Null for the notes right in that folder. */
    const headingOf = (path: string) => {
      if (path === "") return "Not in a folder";
      if (path === top) return null;
      return path.slice(top === "" ? 0 : top.length + 1).replaceAll("/", " / ");
    };
    const elsewhere = [
      "a collection",
      "the folder of a collection or category",
      ...(inboxFolder === null ? [] : ["the inbox"]),
      ...(host.store.days().length > 0 ? ["the journal"] : []),
    ];
    const folders = await Promise.all(
      grouped.map(async (folder) => ({
        folder,
        list: await listOf(
          host.store,
          folder.files,
          category ? SHOWN_ON_PAGE : SHOWN,
          this.opened.has(folder.path),
        ),
      })),
    );
    return (
      <div className="mx-auto max-w-[56rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
        <PageHeader
          title={category ? "Notes" : only || "Other notes"}
          back={
            category ? (
              <a href={categoryHref(category.name)} className="link">
                {category.name}
              </a>
            ) : only ? (
              <a href={OTHER_HREF} className="link">
                Other notes
              </a>
            ) : undefined
          }
          description={
            category || only
              ? undefined
              : `Everything in this vault that isn’t in ${ANY_OF.format(elsewhere)}.`
          }
        />
        {type ? (
          <EmptyState title={`These notes are with ${type.name} now`} illustration="connect">
            Open{" "}
            <a href={collectionHref(type)} className="link">
              {type.name}
            </a>{" "}
            to see them, under Notes.
          </EmptyState>
        ) : files.length === 0 ? (
          <EmptyState
            title={category ? "No notes here now" : only ? "Nothing in this folder now" : "No other notes"}
            illustration="caught-up"
          >
            {category
              ? `Keep a note without a type in the folder ${home ? `“${home}”` : `that holds the ${category.name} collections`}, and it is listed here. In a collection’s own folder, it is listed on that collection’s page.`
              : "Notes you write without a type show up here, by folder."}
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-10">
            {folders.map(({ folder, list }) => (
              <NoteList
                key={folder.path}
                host={host}
                title={headingOf(folder.path) ?? folder.path}
                bare={headingOf(folder.path) === null}
                folder={folder.path}
                list={list}
                showAll={() => {
                  this.opened.add(folder.path);
                  void this.refresh();
                }}
              />
            ))}
            {/* Named only where folders are: with no heading there is no folder to hide. */}
            {category && grouped.length === 1 ? null : (
              <p className="text-muted-foreground text-sm">
                {only && !category ? "Don’t want this folder here?" : "Don’t want a folder here?"}{" "}
                <button type="button" className="link" onClick={host.openSettings}>
                  Hide it in settings
                </button>
              </p>
            )}
          </div>
        )}
      </div>
    );
  }
}

/** The first of these notes under a heading, and a button for the rest. */
export function NoteList({
  host,
  title,
  bare,
  folder,
  list: { rows, count, archived },
  showAll,
  children = <NoteRows host={host} rows={rows} />,
}: {
  host: Host;
  title: string;
  bare?: boolean;
  /** Where a note dropped on this list goes, when it is the list of one folder. */
  folder?: string;
  list: Listed;
  showAll: () => void;
  /** The rows, when they are not drawn the usual way. */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shownBefore = useRef<number | null>(null);
  // "Show all" is gone once pressed: the first note it brought takes the keyboard.
  useEffect(() => {
    if (shownBefore.current === null || rows.length <= shownBefore.current) return;
    box.current?.querySelectorAll<HTMLElement>("li > a")[shownBefore.current]?.focus();
    shownBefore.current = null;
  }, [rows.length]);
  return (
    <div ref={box} data-folder={folder}>
      <Section title={title} bare={bare}>
        {children}
      </Section>
      {rows.length < count + archived ? (
        <button
          type="button"
          className="link mt-3 text-sm"
          onClick={() => {
            shownBefore.current = rows.length;
            showAll();
          }}
        >
          {rows.length === count
            ? `Show archived (${archived})`
            : `Show all ${count}${archived > 0 ? ` and ${archived} archived` : ""}`}
        </button>
      ) : null}
    </div>
  );
}

/** Ordinary notes with their first line, and "Turn into…" under the pointer. */
export function NoteRows({ host, rows }: { host: Host; rows: Row[] }) {
  return rows.map(({ file, line, archived }) => (
    <li key={file.path} className="relative border-rule border-b">
      <a href={fileHref(file)} className={cn(ROW, "py-2.5")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{file.basename}</span>
          {line ? <span className="block truncate text-muted-foreground text-sm">{line}</span> : null}
          {archived ? (
            <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground text-xs">
              <Icon name="archive" className="[&>svg]:size-3.5" />
              Archived
            </span>
          ) : null}
        </span>
        <RelativeTime
          value={new Date(file.stat.mtime)}
          className="kibako-when tabular w-24 shrink-0 whitespace-nowrap text-right text-muted-foreground text-xs"
        />
      </a>
      {/* Beside the link, not in it: the date gives way to this under the pointer. */}
      {host.store.types.size > 0 ? (
        <span className="kibako-turn pointer-events-none absolute inset-y-0 right-0 flex items-center">
          <button
            type="button"
            aria-label={`Turn ${file.basename} into…`}
            onClick={() => host.turnInto(file)}
            className={cn(buttonClass.outline, "pointer-events-auto")}
          >
            Turn into…
          </button>
        </span>
      ) : null}
    </li>
  ));
}
