import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { RelativeTime } from "@/components/app/relative-time";
import { buttonVariants } from "@/components/ui/button";
import { LineIcon } from "@/components/views/icons";
import { RecordMark } from "@/components/views/record-mark";
import type { ViewRecord } from "@/components/views/types";
import { cn } from "@/lib/utils";
import type { Highlight } from "@/lib/view-utils/signals";
import { Icon } from "./icon.tsx";
import type { LoadedNote, TypeCollection } from "./store.ts";
import { titleOf } from "./suggestions.tsx";
import { collectionHref, type Host, noteHref, SUGGESTIONS_HREF } from "./ui.tsx";

const WAITING_SHOWN = 4;
const ROW =
  "-mx-3 flex items-center gap-3 rounded-md px-3 outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring";

export function Home({
  host,
  collections,
  highlights,
  recent,
}: {
  host: Host;
  collections: TypeCollection[];
  highlights: Highlight<ViewRecord>[];
  recent: LoadedNote[];
}) {
  const waiting = host.store.suggestions;
  const empty = recent.length === 0 && waiting.length === 0;
  return (
    <div className="mx-auto max-w-[70rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
      <PageHeader
        title="Home"
        description={
          empty
            ? "Nothing filed yet. Tell your assistant what to remember, or write the first note yourself."
            : "What is waiting on you, what is coming up, and what changed lately."
        }
      />
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-11",
          highlights.length > 0 && "lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-[auto_auto_1fr]",
        )}
      >
        {waiting.length > 0 ? <Waiting host={host} /> : null}

        {highlights.length > 0 ? (
          <Section
            title="Coming up"
            className="lg:col-start-2 lg:row-span-3 lg:row-start-1"
            // Two across on a middling pane, where one column would leave half the page blank.
            listClassName="sm:max-lg:grid sm:max-lg:grid-cols-2 sm:max-lg:gap-x-10"
          >
            {highlights.map(({ record, signal }) => (
              <li key={record.id} className="border-rule border-b">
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
        ) : null}

        {/* The Kibako sidebar already lists these; with folders there, or no sidebar, they are here. */}
        {collections.length > 0 && (!host.railShown || empty) ? (
          <Section
            title="Collections"
            className="lg:col-start-1"
            listClassName="grid sm:grid-cols-2 sm:gap-x-10"
          >
            {collections.map(({ type, files }) => (
              <li key={type.id} className="border-rule border-b">
                <a href={collectionHref(type)} className={cn(ROW, "py-2.5")}>
                  <Icon name={type.icon} className="text-primary" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{type.name}</span>
                  <span className="tabular text-muted-foreground text-sm">{files.length}</span>
                </a>
              </li>
            ))}
          </Section>
        ) : null}

        {empty ? (
          <EmptyState
            title="File your first note"
            illustration="connect"
            className="lg:col-start-1"
            action={
              <button type="button" onClick={host.newNote} className={buttonVariants({ size: "sm" })}>
                New note
              </button>
            }
          >
            Open this vault with your assistant and say “remember that…”. What it saves shows up here.
          </EmptyState>
        ) : null}

        {recent.length > 0 ? (
          <Section title="Recently changed" className="lg:col-start-1">
            {recent.map(({ record, type }) => (
              <li key={record.id} className="border-rule border-b">
                <a href={noteHref(record)} className={cn(ROW, "py-2")}>
                  <Mark host={host} record={record} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{record.title}</span>
                  <span className="hidden w-20 shrink-0 truncate text-muted-foreground text-xs sm:block">
                    {type.name}
                  </span>
                  {record.updatedAt ? (
                    <RelativeTime
                      value={record.updatedAt}
                      className="tabular w-24 shrink-0 whitespace-nowrap text-right text-muted-foreground text-xs"
                    />
                  ) : null}
                </a>
              </li>
            ))}
          </Section>
        ) : null}
      </div>
    </div>
  );
}

function Section({
  title,
  className,
  listClassName,
  children,
}: {
  title: string;
  className?: string;
  listClassName?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn("min-w-0", className)}>
      <h2 className="t-section mb-2">{title}</h2>
      <ul className={cn("border-rule border-t", listClassName)}>{children}</ul>
    </section>
  );
}

/** The note's photo, tint or initials; the type's icon when its cards have none. All one size. */
function Mark({ host, record }: { host: Host; record: ViewRecord }) {
  const type = host.store.types.get(record.packType);
  const cards = type?.view.collection.cards;
  if (cards?.cover || cards?.header.left?.some((e) => e.type === "avatar"))
    return <RecordMark cards={cards} record={record} size="sm" />;
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-rule bg-card text-muted-foreground">
      <Icon name={type?.icon ?? "file-text"} />
    </span>
  );
}

function Waiting({ host }: { host: Host }) {
  // Newest first: the oldest are at the top of the review page.
  const items = [...host.store.suggestions].reverse();
  const count = items.length;
  return (
    <section
      aria-labelledby="kibako-waiting"
      className="min-w-0 self-start rounded-lg border border-pending/35 bg-pending-surface text-pending-foreground lg:col-start-1"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
        <h2 id="kibako-waiting" className="t-section">
          {count} {count === 1 ? "change is" : "changes are"} waiting for your review
        </h2>
        <a href={SUGGESTIONS_HREF} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Review suggestions
        </a>
      </div>
      <ul className="border-pending/25 border-t">
        {items.slice(0, WAITING_SHOWN).map((item) => {
          const type = host.store.typeAt(item.note);
          return (
            <li key={item.file} className="border-pending/20 border-b last:border-b-0">
              <a
                href={SUGGESTIONS_HREF}
                className="flex items-baseline gap-3 px-5 py-2.5 outline-none transition-colors hover:bg-pending/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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
        <p className="border-pending/20 border-t px-5 py-2.5 text-xs">
          and {count - WAITING_SHOWN} more in Suggestions
        </p>
      ) : null}
    </section>
  );
}
