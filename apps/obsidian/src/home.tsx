import type { Highlight } from "@core/vault/view";
import {
  buttonClass,
  EmptyState,
  LineIcon,
  PageHeader,
  RecordMark,
  RelativeTime,
  type ViewRecord,
} from "@core/views";
import { cn } from "cn";
import type { TFile } from "obsidian";
import { type ReactNode, useId } from "react";
import { COLLECTIONS, inOrder, sectionOf } from "./arrangement.ts";
import { Icon } from "./icon.tsx";
import type { Listing, LoadedNote, TypeCollection } from "./store.ts";
import { titleOf } from "./suggestions.tsx";
import {
  categoryHref,
  collectionHref,
  fileHref,
  folderHref,
  type Host,
  JOURNAL_HREF,
  noteHref,
  notesHref,
  now,
  OTHER_HREF,
  SUGGESTIONS_HREF,
} from "./ui.tsx";

const TODAY = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });
const WAITING_SHOWN = 4;
const TWO_ACROSS = "grid sm:grid-cols-2 sm:gap-x-10";
export const ROW =
  "-mx-3 flex items-center gap-3 rounded-md px-3 outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring";

/** A note that changed lately; `note` is null for one that is in no collection. */
export interface Recent {
  file: TFile;
  note: LoadedNote | null;
}

export function Home({
  host,
  listing,
  days,
  highlights,
  recent,
}: {
  host: Host;
  listing: Listing;
  /** How many daily notes there are. */
  days: number;
  highlights: Highlight<ViewRecord>[];
  recent: Recent[];
}) {
  const waiting = host.store.suggestions;
  const { alone, categories, inbox, others } = listing;
  const inboxFolder = host.store.inboxFolder();
  const collections = [...alone, ...categories.flatMap((c) => c.collections)];
  const empty = collections.every((c) => c.files.length + c.archived.length === 0) && waiting.length === 0;
  return (
    <div className="mx-auto max-w-[70rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
      <PageHeader
        title="Home"
        description={
          empty
            ? "Nothing filed yet. Tell your assistant what to remember, or write the first note yourself."
            : TODAY.format(now())
        }
      >
        {empty ? null : (
          <button type="button" onClick={host.newNote} className={buttonClass.outline}>
            New note
          </button>
        )}
      </PageHeader>
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-11",
          highlights.length > 0 && "lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-[auto_auto_1fr]",
        )}
      >
        {waiting.length > 0 ? <Waiting host={host} /> : null}

        <ComingUp host={host} highlights={highlights} />

        {/* The Kibako sidebar already lists these; with folders there, or no sidebar, they are here. */}
        {collections.length > 0 && (!host.railShown || empty)
          ? inOrder(
              [
                ...(alone.length > 0 || inbox.length > 0 || others.length > 0 || days > 0
                  ? [{ key: COLLECTIONS, category: null }]
                  : []),
                ...categories.map((category) => ({ key: sectionOf(category.name), category })),
              ],
              (s) => s.key,
              host.sidebar.sections,
            ).map(({ key, category }) =>
              category === null ? (
                <Section key={key} title="Collections" className="lg:col-start-1" listClassName={TWO_ACROSS}>
                  <CollectionRows collections={alone} />
                  {inboxFolder !== null ? (
                    <NotesRow
                      title="Inbox"
                      icon="inbox"
                      href={folderHref(inboxFolder)}
                      count={inbox.length}
                    />
                  ) : null}
                  <NotesRow title="Journal" icon="calendar-days" href={JOURNAL_HREF} count={days} />
                  <NotesRow title="Other notes" icon="files" href={OTHER_HREF} count={others.length} />
                </Section>
              ) : (
                <Section
                  key={key}
                  title={category.name}
                  href={categoryHref(category.name)}
                  className="lg:col-start-1"
                  listClassName={TWO_ACROSS}
                >
                  <CollectionRows collections={category.collections} />
                  <NotesRow
                    title="Notes"
                    icon="files"
                    href={notesHref(category.name)}
                    count={category.notes.length}
                  />
                </Section>
              ),
            )
          : null}

        {empty ? (
          <EmptyState
            title="File your first note"
            illustration="connect"
            className="lg:col-start-1"
            action={
              <button type="button" onClick={host.newNote} className={buttonClass.primary}>
                New note
              </button>
            }
          >
            Open this vault with your assistant and say “remember that…”. What it saves shows up here.
          </EmptyState>
        ) : null}

        <RecentlyChanged host={host} recent={recent} />
      </div>
    </div>
  );
}

function CollectionRows({ collections }: { collections: TypeCollection[] }) {
  return collections.map(({ type, files }) => (
    <li key={type.id} className="border-rule border-b">
      <a href={collectionHref(type)} className={cn(ROW, "py-2.5")}>
        <Icon name={type.icon} className="text-primary" />
        <span className="min-w-0 flex-1 truncate font-semibold">{type.name}</span>
        <span className="tabular text-muted-foreground text-sm">{files.length}</span>
      </a>
    </li>
  ));
}

/** Leads to notes that are in no collection; nothing when there are none. */
function NotesRow({
  title,
  icon,
  href,
  count,
}: {
  title: string;
  icon: string;
  href: string;
  count: number;
}) {
  if (count === 0) return null;
  return (
    <li className="border-rule border-b">
      <a href={href} className={cn(ROW, "py-2.5")}>
        <Icon name={icon} className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        <span className="tabular text-muted-foreground text-sm">{count}</span>
      </a>
    </li>
  );
}

/** Beside the rest on a wide pane. */
export function ComingUp({ host, highlights }: { host: Host; highlights: Highlight<ViewRecord>[] }) {
  if (highlights.length === 0) return null;
  return (
    <Section
      title="Coming up"
      className="lg:col-start-2 lg:row-span-3 lg:row-start-1"
      // Two across on a middling pane, where one column would leave half the page blank.
      listClassName="sm:max-lg:grid sm:max-lg:grid-cols-2 sm:max-lg:gap-x-10"
    >
      {highlights.map(({ record, signal }) => (
        <li key={`${record.id}/${signal.text}`} className="border-rule border-b">
          <a href={noteHref(record)} className={cn(ROW, "py-3")}>
            <Mark host={host} record={record} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-semibold">{record.title}</span>
              <span
                className={cn(
                  "flex items-start gap-1.5 text-sm",
                  signal.tone === "warn" ? "text-pending-foreground" : "text-muted-foreground",
                )}
              >
                <LineIcon name={signal.icon} />
                <span className="line-clamp-3 first-letter:uppercase">{signal.text}</span>
              </span>
            </span>
          </a>
        </li>
      ))}
    </Section>
  );
}

export function RecentlyChanged({ host, recent }: { host: Host; recent: Recent[] }) {
  if (recent.length === 0) return null;
  return (
    <Section title="Recently changed" className="lg:col-start-1">
      {recent.map(({ file, note }) => (
        <li key={file.path} className="border-rule border-b">
          <a href={note ? noteHref(note.record) : fileHref(file)} className={cn(ROW, "py-2")}>
            {note ? <Mark host={host} record={note.record} /> : <IconMark name="file-text" />}
            <span className="min-w-0 flex-1 truncate font-semibold">
              {note?.record.title ?? file.basename}
            </span>
            <span className="hidden w-20 shrink-0 truncate text-muted-foreground text-xs sm:block">
              {note?.type.name ?? host.store.listNameOf(file)}
            </span>
            <RelativeTime
              value={new Date(file.stat.mtime)}
              className="tabular w-24 shrink-0 whitespace-nowrap text-right text-muted-foreground text-xs"
            />
          </a>
        </li>
      ))}
    </Section>
  );
}

export function Section({
  title,
  href,
  className,
  listClassName,
  bare = false,
  children,
}: {
  title: string;
  /** The page this is a part of. */
  href?: string;
  className?: string;
  listClassName?: string;
  /** No heading: the page header right above names the list, and its rule is the list's first. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn("min-w-0", className)}>
      {bare ? null : (
        <h2 className="t-section mb-2">
          {href ? (
            <a href={href} className="link">
              {title}
            </a>
          ) : (
            title
          )}
        </h2>
      )}
      <ul className={cn(bare ? "-mt-6" : "border-rule border-t", listClassName)}>{children}</ul>
    </section>
  );
}

/** The note's photo, tint or initials; the type's icon when its cards have none. All one size. */
export function Mark({ host, record }: { host: Host; record: ViewRecord }) {
  const type = host.store.types.get(record.type);
  const cards = type?.view.collection.cards;
  if (cards?.cover || cards?.header.left?.some((e) => e.type === "avatar"))
    return <RecordMark cards={cards} record={record} size="sm" />;
  return <IconMark name={type?.icon ?? "file-text"} />;
}

export function IconMark({ name }: { name: string }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-rule bg-card text-muted-foreground">
      <Icon name={name} />
    </span>
  );
}

function Waiting({ host }: { host: Host }) {
  const id = useId();
  // Newest first: the oldest are at the top of the review page.
  const items = [...host.store.suggestions].reverse();
  const count = items.length;
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 self-start overflow-hidden rounded-lg border border-pending/35 bg-card lg:col-start-1"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-pending-surface px-4 py-3 text-pending-foreground">
        <h2 id={id} className="font-semibold text-base">
          {count} {count === 1 ? "change is" : "changes are"} waiting for your review
        </h2>
        <a href={SUGGESTIONS_HREF} className={buttonClass.outline}>
          Review suggestions
        </a>
      </div>
      <ul>
        {items.slice(0, WAITING_SHOWN).map((item) => {
          const type = host.store.typeAt(item.note);
          return (
            <li key={item.file} className="border-rule border-b last:border-b-0">
              <a
                href={SUGGESTIONS_HREF}
                className="flex items-baseline gap-3 px-4 py-2.5 text-muted-foreground outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1">
                  <span className="mr-2.5 font-semibold text-foreground">{titleOf(item.note)}</span>
                  {item.change ? "Suggested edit" : "Suggested deletion"}
                  {type ? ` in ${type.name}` : ""}
                </span>
                <RelativeTime value={item.made} className="tabular shrink-0 text-xs" />
              </a>
            </li>
          );
        })}
      </ul>
      {count > WAITING_SHOWN ? (
        <p className="border-rule border-t px-4 py-2.5 text-muted-foreground text-xs">
          and {count - WAITING_SHOWN} more in Suggestions
        </p>
      ) : null}
    </section>
  );
}
