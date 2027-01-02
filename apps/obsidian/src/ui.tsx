// What a pane or a Bases view draws: the shared Kibako views around notes from the vault.
import { firstWords, type Problem, type VaultType } from "@core/vault";
import { type BrowseState, dressed, isArchived, type Look } from "@core/vault/view";
import {
  buttonClass,
  CollectionView,
  coverFace,
  DetailPageRenderer,
  ElementList,
  EmptyState,
  LookMenu,
  PageHeader,
  type PageWriting,
  pageColumns,
  RecordMark,
  type ViewActions,
  type ViewHost,
  ViewHostContext,
  type ViewRecord,
} from "@core/views";
import { cn } from "cn";
import {
  type App,
  Keymap,
  loadPrism,
  Menu,
  Notice,
  type PaneType,
  Platform,
  TFile,
  type WorkspaceLeaf,
} from "obsidian";
import { Component, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Arrangement } from "./arrangement.ts";
import type { Bar } from "./bases-bar.ts";
import { folderOfCategory, folderOfType, isKeptIn } from "./categories.ts";
import { coloursOf } from "./code-colours.ts";
import { NoteContext } from "./context.ts";
import { headingGone } from "./heading-gone.ts";
import { Icon } from "./icon.tsx";
import { Markdown } from "./markdown.tsx";
import { noteDrag, type Target } from "./note-drag.ts";
import { showNoteMenu, showPlaceMenu } from "./note-menu.ts";
import type { Offered } from "./section-editor.ts";
import type { SidebarKind } from "./sidebar-view.tsx";
import type { LoadedNote, Store, WaitingSuggestion } from "./store.ts";
import { Suggestions } from "./suggestions.tsx";
import { Editor } from "./write.tsx";

export interface Host {
  app: App;
  store: Store;
  /** What cards can do. The same object every time, so cards that didn't change are not drawn again. */
  actions: ViewActions;
  matchTheme: boolean;
  openPage: (path: string, pane: PaneType | boolean) => void;
  /** The note of a suggested change, with the change marked in it. */
  openChange: (suggestion: WaitingSuggestion, pane: PaneType | boolean) => void;
  /** A change was approved or rejected in its note: the chat that it came from says so too. */
  decided: (suggestion: WaitingSuggestion, approved: boolean) => void;
  /** Turns this pane into the note's markdown. `quietly`: without bringing it forward. */
  openMarkdown: (leaf: WorkspaceLeaf, path: string, line?: number, quietly?: boolean) => void;
  openCollection: (type: VaultType, pane: PaneType | boolean) => void;
  /** The Inbox, with these at its top. */
  openSuggestions: (pane?: PaneType | boolean) => void;
  openHome: (pane?: PaneType | boolean) => void;
  /** `folder`: one folder at the top of the vault; without it, every note under Other notes. */
  openOther: (pane?: PaneType | boolean, folder?: string) => void;
  /** The daily notes, one after the other. */
  openJournal: (pane?: PaneType | boolean) => void;
  /** Today's daily note, made from the person's template when it is not there yet. */
  openToday: () => void;
  /** The same for any day, YYYY-MM-DD. */
  openDay: (date: string) => void;
  /** The Journal's month: hidden until the person asks for it, and as they left it from then on. */
  calendarShown: boolean;
  showCalendar: (shown: boolean) => void;
  /** An ordinary note in the editor, ready to write in. `line` from 1. */
  write: (file: TFile, pane: PaneType | boolean, line?: number) => void;
  /** The page of one category of collections. */
  openCategory: (name: string, pane: PaneType | boolean) => void;
  /** The ordinary notes in one category's folders. */
  openNotesOf: (category: string, pane: PaneType | boolean) => void;
  openSettings: () => void;
  /** What a link that is being typed in the note at this path could be to. */
  offer?: (before: string, path: string) => Offered | null;
  /** Ask which type, then make this ordinary note one of it. */
  turnInto: (file: TFile) => void;
  /** Puts a note of a type away, or takes it out again. */
  archive: (file: TFile, archived: boolean) => void;
  /** Moves an ordinary note to this folder; "" is the top of the vault. */
  move: (file: TFile, folder: string) => void;
  /** Ask where this ordinary note belongs, then move it there. */
  moveTo: (file: TFile) => void;
  /** Start an ordinary note in this folder, which is made when it is not there yet. */
  newIn: (folder: string) => void;
  /** Obsidian's own search for a note by its name. */
  findNote: () => void;
  /** The keys that open it too, as Obsidian writes them; "" without any. */
  findKeys: string;
  /** Kibako's list or Obsidian's own folders, on the left. */
  showSidebar: (kind: SidebarKind) => void;
  /** The keys for Obsidian's search in what is open. */
  searchKeys: string;
  /** Ask which type, or none, then start such a note. */
  newNote: () => void;
  newNoteOf: (type: VaultType) => void;
  /** What is chosen above each collection, by type, until Obsidian closes. */
  browse: Map<string, BrowseState>;
  /** Opens one of these notes by chance; without them, one of what is chosen above the type's collection. */
  pick: (type: VaultType, from?: readonly ViewRecord[]) => void;
  /** Where the main pane is, for the sidebar: "home", "journal", "other", "folder:<name>", "category:<name>", "notes:<category>", "note:<path>" (pinned, or at the top of the vault), "type:<id>" or nowhere of ours. */
  current: string | null;
  /** Whether the Kibako sidebar is in sight. */
  railShown: boolean;
  /** How the person arranged the sidebar; the same object until they change it. */
  sidebar: Arrangement;
  arrangeSidebar: (next: Arrangement) => void;
}

const NOTE = "kibako-note:";
/** Any file, opened the way Obsidian opens it. */
const FILE = "kibako-file:";
const COLLECTION = "kibako-type:";
const CATEGORY = "kibako-category:";
const NOTES = "kibako-notes:";
export const HOME_HREF = "/";
export const SUGGESTIONS_HREF = "kibako-suggestions:";
export const OTHER_HREF = "kibako-other:";
export const JOURNAL_HREF = "kibako-journal:";
export const folderHref = (name: string) => `${OTHER_HREF}${encodeURIComponent(name)}`;
export const fileHref = (file: TFile) => `${FILE}${encodeURIComponent(file.path)}`;
export const pageHref = (path: string) => `${NOTE}${encodeURIComponent(path)}`;
export const noteHref = (record: ViewRecord) => pageHref(record.id);
export const categoryHref = (name: string) => `${CATEGORY}${encodeURIComponent(name)}`;
export const notesHref = (category: string) => `${NOTES}${encodeURIComponent(category)}`;
export const collectionHref = (type: VaultType) => `${COLLECTION}${type.id}`;
/** The time in steps of a quarter of an hour, the same object within one: what a card says follows the day. */
let clock = new Date(0);
export function now(): Date {
  const quarter = 15 * 60_000;
  const t = Date.now();
  if (Math.floor(t / quarter) !== Math.floor(clock.getTime() / quarter)) clock = new Date(t);
  return clock;
}
export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const viewHost: ViewHost = {
  Markdown,
  Editor,
  words: firstWords,
  colours: (code, language) => coloursOf(loadPrism, code, language),
  notify: (message) => {
    new Notice(message);
  },
};

const fileAt = (host: Host, href: string): TFile | null => {
  if (!href.startsWith(FILE)) return null;
  const file = host.app.vault.getAbstractFileByPath(decodeURIComponent(href.slice(FILE.length)));
  return file instanceof TFile ? file : null;
};

/** The folder behind a link to a collection, a category, its notes or a folder. */
function folderBehind({ store }: Host, href: string): string | null {
  const types = store.typesByName();
  const after = (start: string) => decodeURIComponent(href.slice(start.length));
  if (href.startsWith(COLLECTION)) {
    const type = store.types.get(after(COLLECTION));
    return type ? folderOfType(type, types) : null;
  }
  if (href.startsWith(CATEGORY)) return folderOfCategory(after(CATEGORY), types);
  if (href.startsWith(NOTES)) return folderOfCategory(after(NOTES), types);
  return href.startsWith(OTHER_HREF) ? after(OTHER_HREF) || null : null;
}

/** The link something is in. A small button beside one, such as the plus, counts as the link. */
const linkAt = (at: Element): Element | null =>
  at.closest("a") ?? at.closest("button")?.parentElement?.querySelector("a") ?? null;

/** What can be started at a link to a place of notes, or in a list with `data-folder`; null where nothing can. */
function startable(host: Host, at: Element): { type: VaultType | null; folder: string | null } | null {
  const { store } = host;
  const href = linkAt(at)?.getAttribute("href") ?? "";
  const type = href.startsWith(COLLECTION) ? (store.types.get(href.slice(COLLECTION.length)) ?? null) : null;
  const list = at.closest("a") ? null : at.closest<HTMLElement>("[data-folder]");
  const behind = folderBehind(host, href) ?? list?.dataset.folder ?? null;
  // Not where the note would be out of sight.
  const folder = behind !== null && store.listsByFolder(`${behind}/`) ? behind : null;
  return type || folder !== null ? { type, folder } : null;
}

/** Every link to a place of notes takes a note, wherever it stands, and so does a list with `data-folder`. */
function dropTarget(host: Host, at: Element, file: TFile): Target | null {
  const link = linkAt(at);
  const behind = folderBehind(host, link?.getAttribute("href") ?? "");
  const list = at.closest<HTMLElement>("[data-folder]");
  const el = behind === null ? list : link;
  const folder = behind ?? list?.dataset.folder;
  if (!el || folder === undefined) return null;
  const path = folder ? `${folder}/${file.name}` : file.name;
  const there = behind === null ? path === file.path : isKeptIn(file.path, behind, host.store.typesByName());
  // Nor where it would be out of sight, or a day of the journal.
  return there || !host.store.listsByFolder(path) ? null : { el, folder };
}

/** The note behind a link of ours, or behind the card or row around what was pressed. */
function pathAt(target: Element): string | null {
  const href = target.closest("a")?.getAttribute("href");
  if (href?.startsWith(NOTE)) return decodeURIComponent(href.slice(NOTE.length));
  if (href?.startsWith(FILE)) return decodeURIComponent(href.slice(FILE.length));
  return href ? null : (target.closest("[data-record-id]")?.getAttribute("data-record-id") ?? null);
}

/** Several notes can be on one page: a link is read from the one it is in. */
const sourceOf = (link: Element | null, path: string): string =>
  link?.closest<HTMLElement>("[data-source]")?.dataset.source ?? path;

/** The scoped root: palette, fonts, and links that open inside Obsidian. */
export function Root({ host, path, children }: { host: Host; path: string; children: ReactNode }) {
  const onClick = (event: MouseEvent) => {
    if (event.button > 1) return;
    // Not `instanceof Element`: a pane in a window of its own has its own Element.
    const link = (event.target as Element).closest?.("a");
    const href = link?.getAttribute("href") ?? "";
    const pane = Keymap.isModEvent(event.nativeEvent);
    if (href.startsWith(NOTE)) host.openPage(decodeURIComponent(href.slice(NOTE.length)), pane);
    else if (href.startsWith(FILE)) {
      const file = fileAt(host, href);
      if (file) void host.app.workspace.getLeaf(pane).openFile(file);
    } else if (href.startsWith(COLLECTION)) {
      const type = host.store.types.get(href.slice(COLLECTION.length));
      if (type) host.openCollection(type, pane);
    } else if (href.startsWith(CATEGORY))
      host.openCategory(decodeURIComponent(href.slice(CATEGORY.length)), pane);
    else if (href.startsWith(NOTES)) host.openNotesOf(decodeURIComponent(href.slice(NOTES.length)), pane);
    else if (href === HOME_HREF) host.openHome(pane);
    else if (href === SUGGESTIONS_HREF) host.openSuggestions(pane);
    else if (href === JOURNAL_HREF) host.openJournal(pane);
    else if (href.startsWith(OTHER_HREF))
      host.openOther(pane, decodeURIComponent(href.slice(OTHER_HREF.length)));
    else if (link?.classList.contains("internal-link")) {
      void host.app.workspace.openLinkText(link.dataset.href ?? href, sourceOf(link, path), pane);
    } else return;
    event.preventDefault();
  };
  const onContextMenu = (event: MouseEvent) => {
    // Something drawn inside this note, such as a base or another note, has filled the menu already.
    if (event.defaultPrevented) return;
    const target = event.target as Element;
    const at = pathAt(target);
    const file = at === null ? null : host.app.vault.getAbstractFileByPath(at);
    if (file instanceof TFile) return showNoteMenu(host, file, event.nativeEvent);
    const place = startable(host, target);
    if (place) return showPlaceMenu(host, place, event.nativeEvent);
    const link = target.closest<HTMLElement>("a.internal-link");
    const to = link?.dataset.href ?? link?.getAttribute("href");
    if (to)
      host.app.workspace.handleLinkContextMenu(Menu.forEvent(event.nativeEvent), to, sourceOf(link, path));
  };
  const drag = noteDrag({
    noteOf: (el) => {
      const file = Platform.isMobile ? null : fileAt(host, el.closest("a")?.getAttribute("href") ?? "");
      return file && host.store.isListedByFolder(file) ? file : null;
    },
    linkTo: (file) => host.app.fileManager.generateMarkdownLink(file, ""),
    targetOf: (el, file) => dropTarget(host, el, file),
    drop: host.move,
  });
  return (
    <NoteContext.Provider value={{ app: host.app, path, offer: host.offer }}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: delegated clicks of the real links inside */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link already fires click */}
      <div
        className={host.matchTheme ? "kibako kibako-match" : "kibako"}
        onClick={onClick}
        onAuxClick={onClick}
        onContextMenu={onContextMenu}
        {...drag}
      >
        <ViewHostContext.Provider value={viewHost}>
          <Boundary>{children}</Boundary>
        </ViewHostContext.Provider>
      </div>
    </NoteContext.Provider>
  );
}

export const cardActions = (store: Store): ViewActions => ({
  detailHref: noteHref,
  patchField: (record, ref, value) => store.patch(record, ref, value),
});

/** A pane that can't be drawn says so, and tries again when what it shows changes. */
class Boundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? "unknown" };
  }
  override componentDidUpdate(before: { children: ReactNode }): void {
    if (this.state.error !== null && before.children !== this.props.children) this.setState({ error: null });
  }
  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <div role="alert" className="p-8">
        <h1 className="t-page">Kibako could not draw this</h1>
        <p className="mt-3">
          Your notes are as they were. Close this tab and open it again, or open the note as markdown.
        </p>
        <p className="mt-2 text-muted-foreground text-sm">
          {error instanceof Error ? error.message : String(error)}
        </p>
      </div>
    );
  }
}

/** One type's notes: in the order given (a Bases view sorts and filters), or as its whole collection. */
function TypeCards({
  host,
  type,
  notes,
  as,
  asked,
  look,
  slot,
}: {
  host: Host;
  type: VaultType;
  notes: LoadedNote[];
  look: Look;
  /** The base asks for archived notes only, so they are in sight at once. */
  asked: boolean;
  /** "part": beside other groups. "embed": the only one, but inside something else. */
  as: "page" | "embed" | "part";
  /** A place in the page's header. */
  slot: HTMLElement | null;
}) {
  const { collection } = type.view;
  const { browse: _, ...plain } = collection;
  const page = as === "page";
  return (
    <CollectionView
      records={notes.map((n) => n.record)}
      config={page ? collection : as === "embed" ? plain : { cards: collection.cards }}
      actions={host.actions}
      now={now()}
      timeZone={timeZone()}
      browse={
        page
          ? host.browse.get(type.id)
          : asked
            ? { seen: "all", filters: {}, sort: "", archived: "with" }
            : undefined
      }
      // What is chosen in a note or a base of the person's own is not the collection's.
      onBrowse={(state) => {
        if (page) host.browse.set(type.id, state);
      }}
      onPick={(records) => host.pick(type, records)}
      part={as === "part"}
      look={look}
      inHeader={page && slot ? (order) => createPortal(order, slot) : undefined}
    />
  );
}

export interface CardGroup {
  heading: string | null;
  notes: LoadedNote[];
}

/** `own`: the type whose own base this is, when it fills a tab; then it reads as that type's page. */
export function Collection({
  host,
  groups,
  skipped,
  own,
  bar = null,
  look,
  onLook,
  children,
}: {
  host: Host;
  groups: CardGroup[];
  skipped: number;
  own: VaultType | null;
  /** What stands in the header in place of Obsidian's bar, when that is not there. */
  bar?: Bar | null;
  /** How the person wants to see it; the same object until they change it. */
  look: Look;
  onLook: (look: Look) => void;
  /** What stands under the cards. */
  children?: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const shown = new Set(groups.flatMap((g) => g.notes.map((n) => n.record.id)));
  const waiting = host.store.suggestions.filter((s) => shown.has(s.note)).length;
  const asked = !own && groups.every((g) => g.notes.every((n) => isArchived(n.record)));
  const blocks = groups.flatMap(({ heading, notes }) =>
    [...new Set(notes.map((n) => n.type))].map((type, _i, all) => ({
      type,
      notes: notes.filter((n) => n.type === type),
      heading: all.length > 1 ? [heading, type.name].filter(Boolean).join(" · ") : heading,
    })),
  );
  const kept = own && host.store.collections().find((c) => c.type.id === own.id);
  const filed = own ? (kept ? kept.files.length + kept.archived.length : 0) : skipped;
  // Under the headings of Obsidian's own Group there are only cards to begin with (see TypeCards).
  const grouped = blocks.length > 1 || groups.some((g) => g.heading !== null);
  const drawn = own && (grouped ? { cards: own.view.collection.cards } : own.view.collection);
  // Kibako puts these in order itself, so Obsidian's own Sort and Group would do nothing or undo it.
  const { browse, sections } = drawn ? dressed(drawn, look) : {};
  const ordered =
    ((browse && !browse.as_given) || sections?.rest.letters) && groups.every((g) => g.heading === null);
  return (
    <div
      data-own={own ? "" : undefined}
      data-ordered={ordered ? "" : undefined}
      className={
        own
          ? cn(
              "mx-auto flex max-w-[84rem] flex-col gap-9 px-4 pb-16 sm:px-8",
              // As on the other pages, or closer to the bar above it.
              bar ? "pt-7 sm:pt-10" : "pt-6",
            )
          : "flex flex-col gap-9 p-4 sm:p-6"
      }
    >
      {own ? (
        <div className="-mb-9">
          <PageHeader
            title={own.name}
            // What it is for, until there is something in it to show that.
            description={shown.size === 0 && filed === 0 ? own.about : undefined}
          >
            {bar && filed > 0 ? (
              <button
                type="button"
                // Obsidian shows this under the pointer.
                aria-label={host.searchKeys ? `Search (${host.searchKeys})` : "Search"}
                onClick={bar.search}
                className={cn(buttonClass.quiet, "max-sm:px-2.5")}
              >
                <Icon name="search" />
              </button>
            ) : null}
            <span ref={setSlot} className="flex items-center text-sm empty:hidden max-sm:-mx-1" />
            {drawn && (shown.size > 0 || filed > 0) ? (
              <LookMenu
                config={drawn}
                look={look}
                records={groups.flatMap((g) => g.notes.map((n) => n.record))}
                onChange={onLook}
                others={bar?.others}
              />
            ) : null}
            <button type="button" onClick={() => host.newNoteOf(own)} className={buttonClass.outline}>
              {/* One thing to the button, which would set its parts apart. */}
              <span>
                New<span className={cn(shown.size > 0 && "max-sm:sr-only")}> {own.noun}</span>
              </span>
            </button>
          </PageHeader>
        </div>
      ) : null}
      {waiting > 0 ? (
        <p className="-mb-4 text-sm">
          <button type="button" className="link" onClick={() => host.openSuggestions()}>
            {waiting === 1 ? "1 suggested change waits" : `${waiting} suggested changes wait`} for you
          </button>
        </p>
      ) : null}
      {blocks.map(({ type, notes, heading }) => (
        <section key={`${heading}/${type.id}`} className="min-w-0">
          {heading === null ? null : <h2 className="t-section mb-4">{heading}</h2>}
          <TypeCards
            host={host}
            type={type}
            notes={notes}
            asked={asked}
            look={look}
            slot={slot}
            as={blocks.length > 1 || heading !== null ? "part" : own ? "page" : "embed"}
          />
        </section>
      ))}
      {blocks.length === 0 ? <NothingHere own={own} filed={filed} /> : null}
      {skipped > 0 ? (
        <p className="text-muted-foreground text-xs">
          {skipped === 1 ? "1 note is" : `${skipped} notes are`} left out: no “kibako” property, or a type
          that isn’t in _types.
        </p>
      ) : null}
      {/* Further off than the headings of the cards are from each other: it is not one of them. */}
      {children ? <div className="mt-6">{children}</div> : null}
    </div>
  );
}

function NothingHere({ own, filed }: { own: VaultType | null; filed: number }) {
  if (filed > 0)
    return (
      <EmptyState title="No notes match" illustration="search">
        Change the filter or the search above to see more.
      </EmptyState>
    );
  return (
    <EmptyState title={own ? `No ${own.name.toLowerCase()} yet` : "Nothing here yet"}>
      {own
        ? `Ask your assistant to save the first ${own.noun}, or write it yourself with “New ${own.noun}”.`
        : "Ask your assistant to save something, or use “New note” in the Kibako sidebar."}
    </EmptyState>
  );
}

function Problems({ problems, open }: { problems: Problem[]; open: (line: number) => void }) {
  if (problems.length === 0) return null;
  return (
    <section
      aria-label="Problems in this note"
      className="mb-7 rounded-md border border-pending/35 bg-pending-surface px-4 py-3 text-pending-foreground"
    >
      <p className="font-medium">
        {problems.length === 1 ? "One line needs a fix" : `${problems.length} lines need a fix`}
      </p>
      <ul className="mt-1.5 space-y-1">
        {problems.map((p) => (
          <li key={`${p.line}-${p.message}`}>
            <button type="button" className="link text-left" onClick={() => open(p.line)}>
              Line {p.line}
            </button>{" "}
            {p.message}
          </li>
        ))}
      </ul>
    </section>
  );
}

const asWords = ({ title, source, record }: LoadedNote) => JSON.stringify([title, source, record.data]);

/**
 * The note as its page shows it. While a section is written in, the page stays as it was, whatever is saved or
 * changed elsewhere; what was written then shows at once, until the note is read again.
 */
function useWritten(host: Host, latest: LoadedNote): { note: LoadedNote; writing: PageWriting } {
  const [held, setHeld] = useState<LoadedNote | null>(null);
  const newest = useRef(latest);
  newest.current = latest;
  /** The note as it was last saved here, and what it was newer than. */
  const written = useRef<{ note: LoadedNote; than: LoadedNote } | null>(null);
  /** What it said when it was held, and after each time it was saved here since. */
  const own = useRef<string[]>([]);
  /** The field of what is written in, when that began and now. */
  const moved = useRef<{ from: string; to: string } | null>(null);
  const current = () => (written.current?.than === newest.current ? written.current.note : newest.current);
  const note = held ?? current();
  const writing: PageWriting = {
    source: note.source,
    save: async (field, was, words) => {
      // Its file may have another name by now.
      const result = await host.store.write(newest.current.record, field, was, words);
      if (result.ok && result.note) {
        written.current = { note: result.note, than: newest.current };
        const from = moved.current?.to === field ? moved.current.from : field;
        moved.current = { from, to: result.field };
        own.current.push(asWords(result.note));
      }
      return result;
    },
    rename: (title) => host.store.rename(newest.current.record, title),
    attach: (file) => host.store.attach(newest.current.record, file),
    hold: (open) => {
      const now = open ? current() : null;
      const { from, to } = moved.current ?? {};
      const lost = from && to && !open ? headingGone(note.type, from, to, current().source) : null;
      if (lost) new Notice(lost, 10_000);
      moved.current = null;
      own.current = now ? [asWords(now)] : [];
      setHeld(now);
    },
    hasChanged: () => !own.current.includes(asWords(newest.current)),
    lost: (label, words) => {
      const said = document.createDocumentFragment();
      const copy = document.createElement("button");
      copy.textContent = "Copy it";
      copy.addEventListener("click", () => void navigator.clipboard.writeText(words));
      said.append(`What you wrote in “${label}” of ${note.title} could not be saved. `, copy);
      // Until it is pressed: these words are nowhere else.
      new Notice(said, 0);
    },
  };
  return { note, writing };
}

/** How a note's page fills its pane. */
export function pageLook({ type, detail, record, title }: LoadedNote) {
  const { cards } = type.view.collection;
  const face = cards?.cover && coverFace(cards.cover, record.data, title);
  // A big empty poster would say nothing about the note.
  const cover = face?.tall && !face.photo ? undefined : face;
  // One column holds words and code alike, as wide as Obsidian's own readable line.
  const { two } = pageColumns(detail, record.data);
  const className = cn(
    // With nothing beside them, words are as wide as the page.
    "mx-auto px-4 py-6 outline-none [--measure:none] min-[26rem]:px-6 sm:px-8 sm:py-8",
    cover ? "max-w-[70rem]" : "max-w-[48rem]",
    // Until there is room for the second column, it stands under the first.
    two && "lg:max-w-[70rem] lg:[--measure:62ch]",
  );
  const leading = cards?.header.left?.some((e) => e.type === "avatar") ? (
    <RecordMark cards={cards} record={record} size="xl" />
  ) : undefined;
  return { cover, leading, className };
}

export function NotePage({
  host,
  note: latest,
  edit,
  children,
}: {
  host: Host;
  note: LoadedNote;
  /** What stands under the note. */
  children?: ReactNode;
  /** Shows the note's markdown, at a line. */
  edit: (line?: number) => void;
}) {
  const { note, writing } = useWritten(host, latest);
  const { type, record } = note;
  const { cards } = type.view.collection;
  const suggested: WaitingSuggestion[] = host.store.suggestions.filter((s) => s.note === record.id);
  const { cover, leading, className } = pageLook(note);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The button that brought the person here went with the page before.
    const doc = page.current?.ownerDocument;
    if (doc && doc.activeElement === doc.body) page.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={page} tabIndex={-1} className={className}>
      <Problems problems={note.problems} open={edit} />
      {isArchived(record) ? (
        <p className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-sm">
          <span className="inline-flex items-center gap-2">
            <Icon name="archive" />
            Archived: hidden in {type.name}.
          </span>
          <button
            type="button"
            className="link rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              const file = host.app.vault.getAbstractFileByPath(record.id);
              if (file instanceof TFile) host.archive(file, false);
              // This line is about to go.
              page.current?.focus({ preventScroll: true });
            }}
          >
            Unarchive
          </button>
        </p>
      ) : null}
      <Suggestions host={host} items={suggested} className="mb-7" />
      <DetailPageRenderer
        data={record}
        config={note.detail}
        patchField={(ref, value, index) => host.store.patch(record, ref, value, index)}
        writing={writing}
        cover={cover}
        leading={leading}
        now={now()}
        timeZone={timeZone()}
        toolbar={
          <>
            <ElementList
              elements={cards?.header.right}
              record={record}
              actions={host.actions}
              now={now()}
              timeZone={timeZone()}
            />
            {type.view.collection.browse?.practice ? (
              <button type="button" className={buttonClass.outline} onClick={() => host.pick(type)}>
                Pick another
              </button>
            ) : null}
          </>
        }
      />
      {children}
    </div>
  );
}

/** A note whose type is missing or broken: say which file to look at. */
export function BrokenType({ typeId, problems }: { typeId: string; problems: Problem[] }) {
  return (
    <div className="p-8">
      <h1 className="t-page">This note can’t be shown yet</h1>
      {problems.length === 0 ? (
        <p className="mt-3">
          There is no type called “{typeId}”. Add _types/{typeId}.md, or fix the note’s kibako property.
        </p>
      ) : (
        <>
          <p className="mt-3">_types/{typeId}.md needs a fix:</p>
          <ul className="mt-2 space-y-1">
            {problems.map((p) => (
              <li key={`${p.line}-${p.message}`}>
                Line {p.line}: {p.message}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
