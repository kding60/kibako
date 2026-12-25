import { cn } from "cn";
import { Fragment, type ReactNode } from "react";
import { Icon, KIBAKO_ICON } from "./icon.tsx";
import { topLevel } from "./other-notes.ts";
import { ReactView } from "./react-view.tsx";
import type { TypeCollection } from "./store.ts";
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
  SUGGESTIONS_HREF,
} from "./ui.tsx";

export const SIDEBAR_VIEW = "kibako-sidebar";

/** Home, Suggestions and the collections in Obsidian's left sidebar, in place of the folders. */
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
  "kibako-rail-item flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-left text-sidebar-foreground/85 text-sm outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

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
    <a
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        ITEM,
        current && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-(--shadow-card)",
      )}
    >
      <Icon name={icon} className={current ? undefined : "opacity-80"} />
      {children}
    </a>
  );
}

/** Names the list under it, and opens the page of all of it. */
function Heading({
  href,
  count,
  current,
  children,
}: {
  href: string;
  count: number;
  current: boolean;
  children: ReactNode;
}) {
  return (
    <h2 className="mt-5 text-xs">
      <a
        href={href}
        aria-current={current ? "page" : undefined}
        className={cn(
          "flex items-center gap-3 rounded-md px-2.5 py-1.5 font-medium text-rail-muted outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
          current && "bg-sidebar-accent text-sidebar-accent-foreground shadow-(--shadow-card)",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{children}</span>
        <span className="tabular font-normal">{count}</span>
      </a>
    </h2>
  );
}

function Collections({
  host,
  collections,
  children,
}: {
  host: Host;
  collections: TypeCollection[];
  /** What stands below them. */
  children?: ReactNode;
}) {
  return (
    <ul className="flex flex-col gap-px">
      {collections.map(({ type, files }) => (
        <li key={type.id} className="group/type relative">
          <Item href={collectionHref(type)} icon={type.icon} current={host.current === `type:${type.id}`}>
            <span className="min-w-0 flex-1 truncate">{type.name}</span>
            <span className="tabular text-rail-muted text-xs group-focus-within/type:opacity-0 group-hover/type:opacity-0">
              {files.length}
            </span>
          </Item>
          {/* Beside the link, not in it: the count gives way to "add one" under the pointer. */}
          <button
            type="button"
            aria-label={`New ${type.noun}`}
            onClick={() => host.newNoteOf(type)}
            className="kibako-rail-add absolute top-1 right-1 flex size-7 items-center justify-center rounded-md text-rail-muted opacity-0 outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/type:opacity-100"
          >
            <Icon name="plus" />
          </button>
        </li>
      ))}
      {children}
    </ul>
  );
}

function Sidebar({ host }: { host: Host }) {
  const { store, current } = host;
  const waiting = store.suggestions.length;
  const { alone, categories, others } = store.listing();
  const { folders, loose } = topLevel(others);
  return (
    <nav aria-label="Kibako" className="flex min-h-full flex-col px-3 pt-2 pb-3 text-sidebar-foreground">
      <div className="flex flex-col gap-px">
        <button type="button" onClick={host.newNote} className={ITEM}>
          <Icon name="square-pen" className="opacity-80" />
          New note
        </button>
        <Item href={HOME_HREF} icon="house" current={current === "home"}>
          Home
        </Item>
        <Item href={SUGGESTIONS_HREF} icon="inbox" current={current === "suggestions"}>
          <span className="flex-1">Suggestions</span>
          {waiting > 0 ? (
            <span className="tabular min-w-5 rounded-full bg-pending px-1.5 text-center font-semibold text-[0.75rem] text-pending-ink leading-5">
              {waiting}
              <span className="sr-only"> waiting for review</span>
            </span>
          ) : null}
        </Item>
        {store.days().length > 0 ? (
          <Item href={JOURNAL_HREF} icon="calendar-days" current={current === "journal"}>
            Journal
          </Item>
        ) : null}
      </div>
      {alone.length > 0 || categories.length === 0 ? (
        <>
          <h2 className="mt-6 px-2.5 pb-1.5 font-medium text-rail-muted text-xs">Collections</h2>
          <Collections host={host} collections={alone} />
        </>
      ) : null}
      {store.types.size === 0 ? (
        <p className="px-2.5 text-rail-muted text-sm">No types yet. Add one to the _types folder.</p>
      ) : null}
      {categories.map(({ name, collections, notes }) => (
        <Fragment key={name}>
          <Heading
            href={categoryHref(name)}
            count={collections.reduce((sum, c) => sum + c.files.length, notes.length)}
            current={current === `category:${name}`}
          >
            {name}
          </Heading>
          <Collections host={host} collections={collections}>
            {notes.length > 0 ? (
              <li>
                <Item href={notesHref(name)} icon="files" current={current === `notes:${name}`}>
                  <span className="min-w-0 flex-1 truncate">Notes</span>
                  <span className="tabular text-rail-muted text-xs">{notes.length}</span>
                </Item>
              </li>
            ) : null}
          </Collections>
        </Fragment>
      ))}
      {others.length > 0 ? (
        <>
          <Heading href={OTHER_HREF} count={others.length} current={current === "other"}>
            Other notes
          </Heading>
          <ul className="flex flex-col gap-px">
            {folders.map(({ name, count }) => (
              <li key={name}>
                <Item href={folderHref(name)} icon="folder" current={current === `folder:${name}`}>
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="tabular text-rail-muted text-xs">{count}</span>
                </Item>
              </li>
            ))}
            {loose.slice(0, LOOSE).map((file) => (
              <li key={file.path}>
                <Item href={fileHref(file)} icon="file-text" current={current === `note:${file.path}`}>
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
          </ul>
        </>
      ) : null}
    </nav>
  );
}
