import { INBOX } from "@core/vault";
import { cn } from "cn";
import { Platform, type TFile } from "obsidian";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type Arrangement,
  COLLECTIONS,
  inOrder,
  isPinned,
  itemOf,
  noteOf,
  notesOf,
  OTHER,
  PINNED,
  pinsOf,
  pinToggled,
  placed,
  sectionOf,
  toggled,
} from "./arrangement.ts";
import { Icon, KIBAKO_ICON } from "./icon.tsx";
import logo from "./logo.svg";
import { topLevel } from "./other-notes.ts";
import { ReactView } from "./react-view.tsx";
import { reorderable } from "./reorder.ts";
import type { Listing, TypeCollection } from "./store.ts";
import {
  categoryHref,
  collectionHref,
  fileHref,
  folderHref,
  HOME_HREF,
  type Host,
  JOURNAL_HREF,
  notesHref,
  OTHER_HREF,
  pageHref,
  SUGGESTIONS_HREF,
} from "./ui.tsx";

export const SIDEBAR_VIEW = "kibako-sidebar";

export type SidebarKind = "kibako" | "folders";

const SWITCH = "kibako-switch";

/** The button that was pressed went out of sight with its sidebar: on to the same one in the other. */
export function focusSwitch(view: HTMLElement): void {
  view.querySelector<HTMLElement>(`.${SWITCH}`)?.focus();
}

/** Home, the Inbox and the collections in Obsidian's left sidebar, in place of the folders. */
export class SidebarView extends ReactView {
  override navigation = false;

  getViewType(): string {
    return SIDEBAR_VIEW;
  }

  getDisplayText(): string {
    return "Kibako";
  }

  override getIcon(): string {
    return KIBAKO_ICON;
  }

  protected draw(host: Host): ReactNode {
    return <Sidebar host={host} />;
  }
}

/** Loose notes listed by name; the rest are a click away on the page. */
const LOOSE = 12;
const ITEM =
  "kibako-rail-item flex h-8 w-full items-center gap-3 rounded-md px-2.5 text-left text-sidebar-foreground/85 text-sm outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

const CURRENT = "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-(--shadow-card)";

const DO =
  "kibako-rail-item mb-2 flex h-8 w-full items-center justify-center gap-2 rounded-md border border-foreground/20 text-sidebar-foreground/85 text-sm outline-none transition-colors hover:border-foreground/35 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** How many notes a list has, only while its row is pointed at or has the keyboard: the numbers that are always
 *  there are those that wait for the person. A screen reader always has it. In a `group/type`. */
const COUNT =
  "tabular font-normal text-rail-muted text-xs opacity-0 group-hover/type:opacity-100 group-has-[:focus-visible]/type:opacity-100";

/** For what is pressed less: without a frame, so that there is one button to see. */
const ICON =
  "kibako-rail-item flex h-8 w-9 flex-none items-center justify-center rounded-md text-sidebar-foreground/85 outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

function Item({
  href,
  icon,
  current,
  children,
}: {
  href: string;
  icon: string;
  current: boolean;
  children: ReactNode;
}) {
  return (
    <a href={href} aria-current={current ? "page" : undefined} className={cn(ITEM, current && CURRENT)}>
      <Icon name={icon} className={current ? undefined : "opacity-80"} />
      {children}
    </a>
  );
}

/** Names the list under it, closes and opens it, and leads to the page of all of it when there is one. */
function Heading({
  name,
  href,
  count,
  open,
  current,
  holdsCurrent,
  toggle,
}: {
  name: string;
  href?: string;
  count?: number;
  open: boolean;
  current: boolean;
  /** Closed, with the page the person is on inside. */
  holdsCurrent: boolean;
  toggle: () => void;
}) {
  const chevron = (
    <Icon
      name="chevron-down"
      className={cn("transition-transform motion-reduce:transition-none", !open && "-rotate-90")}
    />
  );
  const words = cn(
    // The name stands above the names in the list, the arrow above their icons.
    "kibako-rail-heading flex h-7 w-full items-center gap-3 rounded-md pr-2.5 text-left font-medium text-rail-muted outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
    holdsCurrent && "font-semibold text-sidebar-accent-foreground",
    current && "bg-sidebar-accent text-sidebar-accent-foreground shadow-(--shadow-card)",
  );
  if (!href)
    return (
      <h2 data-grip className="text-xs">
        <button type="button" aria-expanded={open} onClick={toggle} className={cn(words, "pl-2.5")}>
          {chevron}
          {name}
        </button>
      </h2>
    );
  return (
    <div data-grip className="group/type relative">
      <h2 className="text-xs">
        <a href={href} aria-current={current ? "page" : undefined} className={cn(words, "pl-[2.375rem]")}>
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className={COUNT}>{count}</span>
        </a>
      </h2>
      <button
        type="button"
        aria-label={`${name} in the sidebar`}
        aria-expanded={open}
        onClick={toggle}
        className="kibako-rail-toggle absolute inset-y-0 left-1 flex w-7 items-center justify-center rounded-md text-rail-muted outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {chevron}
      </button>
    </div>
  );
}

function TypeRow({ host, type, files }: TypeCollection & { host: Host }) {
  return (
    <div className="group/type relative">
      <Item href={collectionHref(type)} icon={type.icon} current={host.current === itemOf(type)}>
        <span className="min-w-0 flex-1 truncate">{type.name}</span>
        {/* Clear of the plus. */}
        <span className={cn(COUNT, "mr-6")}>{files.length}</span>
      </Item>
      <RowButton icon="plus" label={`New ${type.noun}`} onClick={() => host.newNoteOf(type)} />
    </div>
  );
}

/** Beside the row's link, not in it, and only under the pointer. In a `group/type`. */
function RowButton({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="kibako-rail-add absolute top-0.5 right-1 flex size-7 items-center justify-center rounded-md text-rail-muted opacity-0 outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/type:opacity-100"
    >
      <Icon name={icon} />
    </button>
  );
}

function NotesRow({
  count,
  children,
  ...item
}: Omit<Parameters<typeof Item>[0], "children"> & { count: number; children: string }) {
  return (
    <div className="group/type">
      <Item {...item}>
        <span className="min-w-0 flex-1 truncate">{children}</span>
        <span className={COUNT}>{count}</span>
      </Item>
    </div>
  );
}

/** What waits for the person, so its numbers are always there. */
function InboxRow({
  count,
  waiting,
  ...item
}: Pick<Parameters<typeof Item>[0], "href" | "current"> & {
  /** Null where there is no list to count. */
  count: number | null;
  /** How many of an assistant's suggestions wait there. */
  waiting: number;
}) {
  return (
    <Item icon="inbox" {...item}>
      <span className="min-w-0 flex-1 truncate">Inbox</span>
      {waiting > 0 ? (
        <span className="tabular min-w-5 rounded-full bg-pending px-1.5 text-center font-semibold text-[0.75rem] text-pending-ink leading-5">
          {waiting}
          <span className="sr-only"> waiting for review</span>
        </span>
      ) : null}
      {count === null ? null : (
        <span className="tabular text-rail-muted text-xs">
          {count}
          {waiting > 0 ? <span className="sr-only"> notes</span> : null}
        </span>
      )}
    </Item>
  );
}

interface Row {
  key: string;
  /** Said when it is moved. */
  name: string;
  row: ReactNode;
}

interface SectionOf {
  key: string;
  name: string;
  href?: string;
  count?: number;
  /** What the person can put in an order. */
  rows: Row[];
  /** What stands below those. */
  below?: ReactNode;
}

/** Where the person is, as the keys of the categories are written. */
const here = ({ current }: Host) => current?.toLowerCase();

function PinRow({ host, file, unpin }: { host: Host; file: TFile; unpin: () => void }) {
  const type = host.store.typeAt(file.path);
  return (
    <div className="group/type relative">
      <Item
        href={type ? pageHref(file.path) : fileHref(file)}
        icon={type?.icon ?? "file-text"}
        current={host.current === noteOf(file.path)}
      >
        <span className="min-w-0 flex-1 truncate group-hover/type:pr-6 group-has-[:focus-visible]/type:pr-6">
          {file.basename}
        </span>
      </Item>
      <RowButton icon="pin-off" label={`Unpin ${file.basename}`} onClick={unpin} />
    </div>
  );
}

function sectionsOf(
  host: Host,
  { alone, categories, others }: Listing,
  now: Arrangement,
  unpin: (path: string) => void,
): SectionOf[] {
  const { store, current, app } = host;
  const { folders, loose: atTop } = topLevel(others);
  // Once in the sidebar is enough.
  const loose = atTop.filter((file) => !isPinned(now, file.path));
  const typeRow = (collection: TypeCollection): Row => ({
    key: itemOf(collection.type),
    name: collection.type.name,
    row: <TypeRow host={host} {...collection} />,
  });
  const sections: SectionOf[] = [];
  const pins = pinsOf(now).flatMap((path) => app.vault.getFileByPath(path) ?? []);
  if (pins.length > 0)
    sections.push({
      key: PINNED,
      name: "Pinned",
      rows: pins.map((file) => ({
        key: noteOf(file.path),
        name: file.basename,
        row: <PinRow host={host} file={file} unpin={() => unpin(file.path)} />,
      })),
    });
  if (alone.length > 0 || categories.length === 0)
    sections.push({
      key: COLLECTIONS,
      name: "Collections",
      rows: alone.map(typeRow),
      below:
        store.types.size === 0 ? (
          <li className="px-2.5 text-rail-muted text-sm">No types yet. Add one to the _types folder.</li>
        ) : undefined,
    });
  for (const { name, collections, notes } of categories) {
    const key = notesOf(name);
    const rows = collections.map(typeRow);
    if (notes.length > 0)
      rows.push({
        key,
        name: "Notes",
        row: (
          <NotesRow href={notesHref(name)} icon="files" current={here(host) === key} count={notes.length}>
            Notes
          </NotesRow>
        ),
      });
    sections.push({
      key: sectionOf(name),
      name,
      href: categoryHref(name),
      count: collections.reduce((sum, c) => sum + c.files.length, notes.length),
      rows,
    });
  }
  // Also when all of them are archived: its page is the way to those.
  if (others.length > 0 || store.listing(true).others.length > 0)
    sections.push({
      key: OTHER,
      name: "Other notes",
      href: OTHER_HREF,
      count: others.length,
      rows: folders.map(({ name, count }) => ({
        key: `folder:${name}`,
        name,
        row: (
          <NotesRow
            href={folderHref(name)}
            icon="folder"
            current={current === `folder:${name}`}
            count={count}
          >
            {name}
          </NotesRow>
        ),
      })),
      below: (
        <>
          {loose.slice(0, LOOSE).map((file) => (
            // Taken to a folder with the mouse, not to another place in this list.
            <li key={file.path} data-drag={Platform.isMobile ? undefined : ""}>
              <Item href={fileHref(file)} icon="file-text" current={current === noteOf(file.path)}>
                <span className="min-w-0 flex-1 truncate">{file.basename}</span>
              </Item>
            </li>
          ))}
          {loose.length > LOOSE ? (
            <li>
              <Item href={OTHER_HREF} icon="ellipsis" current={false}>
                {loose.length - LOOSE} more
              </Item>
            </li>
          ) : null}
        </>
      ),
    });
  return sections;
}

/** Whether the page the person is on is a row of this section, listed or not. */
const holds = ({ key, rows }: SectionOf, host: Host, now: Arrangement) =>
  rows.some((r) => r.key === host.current || r.key === here(host)) ||
  (key === OTHER &&
    host.current?.startsWith(noteOf("")) === true &&
    now.items[PINNED]?.includes(host.current) !== true);

/** The sections as the person has arranged them. Kept here too, so that a move shows at once. */
function useArrangement(host: Host) {
  const [{ from, now }, set] = useState({ from: host.sidebar, now: host.sidebar });
  // Changed elsewhere since.
  if (from !== host.sidebar) set({ from: host.sidebar, now: host.sidebar });
  const latest = useRef(now);
  latest.current = now;
  const change = (next: Arrangement) => {
    flushSync(() => set((was) => ({ ...was, now: next })));
    host.arrangeSidebar(next);
  };
  return { now, latest, change };
}

function Sections({ host, listing }: { host: Host; listing: Listing }) {
  const { now, latest, change } = useArrangement(host);
  const box = useRef<HTMLDivElement>(null);
  const [said, say] = useState("");
  const unpin = (path: string) => {
    const links = () => [
      ...(box.current?.querySelectorAll<HTMLElement>(`[data-move="${PINNED}"] li a`) ?? []),
    ];
    const at = links().findIndex((a) => a.parentElement?.contains(a.ownerDocument.activeElement));
    change(pinToggled(latest.current, path));
    const left = links();
    // Its button is gone: on to the pin that took its place, or the first of what is below.
    (left[Math.min(at, left.length - 1)] ?? box.current?.querySelector<HTMLElement>("a, button"))?.focus();
  };
  const sections = inOrder(sectionsOf(host, listing, now, unpin), (s) => s.key, now.sections);
  const drop = (el: HTMLElement, keys: string[]) => {
    const key = el.dataset.move ?? "";
    // The list it is in, or none for a section.
    const within = el.parentElement?.closest<HTMLElement>("[data-move]")?.dataset.move ?? null;
    change(placed(latest.current, within, keys));
    const names = within === null ? sections : (sections.find((s) => s.key === within)?.rows ?? []);
    say(`${names.find((n) => n.key === key)?.name ?? ""}: ${keys.indexOf(key) + 1} of ${keys.length}`);
  };
  const dropped = useRef(drop);
  dropped.current = drop;
  useEffect(
    () => (box.current && reorderable(box.current, (el, keys) => dropped.current(el, keys))) || undefined,
    [],
  );
  return (
    <>
      <div ref={box} className="kibako-rail-sections">
        {sections.map((section) => {
          const { key, name, href, count, rows, below } = section;
          const open = !now.closed.includes(key);
          return (
            <section key={key} data-move={key} aria-label={name} className="mt-4 rounded-md">
              <Heading
                name={name}
                href={href}
                count={count}
                open={open}
                current={here(host) === key}
                holdsCurrent={!open && holds(section, host, now)}
                toggle={() => change(toggled(latest.current, key))}
              />
              {open ? (
                <ul className="mt-px flex flex-col gap-px">
                  {inOrder(rows, (r) => r.key, now.items[key]).map((r) => (
                    <li key={r.key} data-move={r.key} data-grip className="rounded-md">
                      {r.row}
                    </li>
                  ))}
                  {below}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

/** The first row of the left sidebar, whichever list is below it. */
export function SidebarTop({ host, shown }: { host: Host; shown: SidebarKind }) {
  const folders = shown === "folders";
  const { current } = host;
  return (
    <div className="mb-2 flex gap-1 text-sidebar-foreground">
      <a
        href={HOME_HREF}
        aria-label="Kibako home"
        aria-current={current === "home" ? "page" : undefined}
        className={cn(ITEM, "min-w-0 flex-1 gap-2.5 px-2", current === "home" && CURRENT)}
      >
        <img src={logo} alt="" draggable={false} className="size-5 flex-none" />
        <span className="truncate font-heading text-foreground text-lg leading-none">Kibako</span>
      </a>
      <button
        type="button"
        // Obsidian shows this under the pointer.
        aria-label={host.findKeys ? `Find a note (${host.findKeys})` : "Find a note"}
        onClick={host.findNote}
        className={ICON}
      >
        <Icon name="search" className="opacity-80" />
      </button>
      <button
        type="button"
        aria-label={folders ? "Back to Kibako" : "Show folders"}
        onClick={() => host.showSidebar(folders ? "kibako" : "folders")}
        className={cn(ICON, SWITCH, folders && CURRENT)}
      >
        <Icon name="folder-tree" className={folders ? undefined : "opacity-80"} />
      </button>
    </div>
  );
}

export function Sidebar({ host }: { host: Host }) {
  const { store, current } = host;
  const waiting = store.suggestions.length;
  const listing = store.listing();
  const inbox = store.inboxFolder();
  const inInbox = current === `folder:${inbox ?? INBOX}`;
  return (
    <nav aria-label="Kibako" className="flex min-h-full flex-col px-3 pt-2 pb-3 text-sidebar-foreground">
      <SidebarTop host={host} shown="kibako" />
      <button type="button" onClick={host.newNote} className={DO}>
        <Icon name="square-pen" className="opacity-80" />
        New note
      </button>
      <div className="flex flex-col gap-px">
        {/* Without a folder it is here for as long as something waits, or the person is still on it. */}
        {inbox !== null || waiting > 0 || inInbox ? (
          <InboxRow
            href={inbox === null ? SUGGESTIONS_HREF : folderHref(inbox)}
            current={inInbox}
            waiting={waiting}
            // Beside the amber number a 0 would only be misread.
            count={
              inbox === null || (waiting > 0 && listing.inbox.length === 0) ? null : listing.inbox.length
            }
          />
        ) : null}
        {store.days().length > 0 ? (
          <div className="group/type relative">
            <Item href={JOURNAL_HREF} icon="calendar-days" current={current === "journal"}>
              Journal
            </Item>
            {/* Not a plus: there is one note a day, and it can be there already. */}
            <RowButton icon="pencil" label="Write today’s note" onClick={host.openToday} />
          </div>
        ) : null}
      </div>
      <Sections host={host} listing={listing} />
    </nav>
  );
}
