import type { PackSchema, PendingChangeView } from "@core/domain";
import { defaultPacks } from "@core/packs";
import { ArchiveIcon, ChevronLeftIcon, ChevronRightIcon, FilePlusIcon, PencilLineIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ApproveAllButton } from "@/components/app/approve-all-button";
import { DiffView } from "@/components/app/diff-view";
import { EmptyState } from "@/components/app/empty-state";
import { PackIcon } from "@/components/app/pack-icon";
import { PageHeader } from "@/components/app/page-header";
import { Provenance } from "@/components/app/provenance";
import { RelativeTime } from "@/components/app/relative-time";
import { InboxKeys, QueueLink, ReviewHeading } from "@/components/app/suggestions-desk";
import { InboxItemActions } from "@/components/app/suggestions-item";
import { buttonVariants } from "@/components/ui/button";
import { RecordMark } from "@/components/views/record-mark";
import { getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import { loadPackSchema, loadPackSettings, loadPackView } from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { cn } from "@/lib/utils";
import { resolveFormSections } from "@/lib/view-utils/form-layout";
import { OPERATION_LABEL, pendingReasonLabel } from "@/lib/view-utils/pending";
import { unwrap } from "@/lib/view-utils/result";
import { fieldLabels, properties } from "@/lib/view-utils/schema-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Suggestions" };

const OPERATION_ICON = { create: FilePlusIcon, update: PencilLineIcon, archive: ArchiveIcon } as const;
/** Short form for the queue ("New", "Edit", "Archive"); the review pane spells it out. */
const OPERATION_SHORT = { create: "New", update: "Edit", archive: "Archive" } as const;

function itemHref(id: string): string {
  return `/suggestions?item=${encodeURIComponent(id)}`;
}

/**
 * The review desk (redesign pass, 2026-12-07): the queue of waiting changes beside the one being
 * reviewed. Selection is `?item=<id>` (links, so it works without JS and can be shared); after a
 * decision the desk moves to the next change. Oldest first, like "Approve all".
 */
export default async function InboxPage({ searchParams }: PageProps<"/suggestions">) {
  const user = await requireUser();
  const services = getServices(user);
  const sp = await searchParams;
  const requested = Array.isArray(sp.item) ? sp.item[0] : sp.item;
  const { items, packs, index, item, schemaR, viewR } = await withTenantBatch(user.id, async () => {
    const [pendingR, settingsR] = await Promise.all([
      services.pending.list(user.id, { status: "pending", limit: 200 }),
      loadPackSettings(user),
    ]);
    const items = [...unwrap(pendingR).items].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    const packs = unwrap(settingsR).packs;
    if (items.length === 0) {
      return { items, packs, index: 0, item: null, schemaR: null, viewR: null } as const;
    }
    const index = Math.max(
      0,
      items.findIndex((i) => i.id === requested),
    );
    const item = items[index] as PendingChangeView;
    const [schemaR, viewR] = await Promise.all([
      loadPackSchema(user, item.packType),
      loadPackView(user, item.packType),
    ]);
    return { items, packs, index, item, schemaR, viewR } as const;
  });

  if (!item || !schemaR || !viewR) {
    return (
      <div>
        <PageHeader
          title="Suggestions"
          description="Changes your assistant suggested. Nothing here is saved until you approve it."
        />
        <EmptyState
          title="All caught up"
          illustration="caught-up"
          className="py-10"
          action={
            <Link href="/activity" className={buttonVariants({ variant: "outline", size: "sm" })}>
              See what was saved recently
            </Link>
          }
        >
          Nothing is waiting on you. When your assistant suggests a change to a pack that asks first, it waits
          here until you approve, edit or reject it.
        </EmptyState>
      </div>
    );
  }

  const prev = items[index - 1];
  const next = items[index + 1];
  // After a decision: the next change, else the one before, else the (now empty) Inbox.
  const after = next ?? prev;
  const pack = packs.find((p) => p.packType === item.packType);
  const schema: PackSchema["schema"] | null = schemaR.ok ? schemaR.value.schema : null;
  const view = viewR.ok ? viewR.value.view : null;
  // "Edit & approve" uses the pack's form layout, like the edit page: same sections, and fields
  // the layout hides (the recipe photo, which has no control yet) are not shown and are kept.
  const formSections = schema && view ? resolveFormSections(schema, view.form) : undefined;
  // The record's face beside its title (a recipe's photo or tint swatch) for a change to a record
  // that exists; a suggested new record has no photo (assistants never set one).
  const mark =
    item.operation !== "create" && item.currentData && view?.collection.cards?.cover ? (
      <RecordMark
        cards={view.collection.cards}
        record={{ id: item.recordId, packType: item.packType, data: item.currentData, title: item.title }}
        size="lg"
      />
    ) : null;
  const order = schema ? properties(schema).map(([name]) => name) : undefined;
  const packDef = defaultPacks.find((p) => p.type === item.packType);
  const packName = (type: string) => packs.find((p) => p.packType === type)?.displayName ?? type;

  const queue = (
    <nav aria-label="Waiting for review" className="min-w-0">
      <h2 className="mb-2 font-semibold text-sm">
        Waiting <span className="tabular font-normal text-muted-foreground">{items.length}</span>
      </h2>
      <ol className="flex flex-col gap-1">
        {items.map((i) => {
          const Icon = OPERATION_ICON[i.operation];
          const current = i.id === item.id;
          return (
            <li key={i.id}>
              <QueueLink
                href={itemHref(i.id)}
                aria-current={current ? "true" : undefined}
                scroll={false}
                className={cn(
                  "grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-lg border px-3 py-2.5 outline-none transition-[background-color,border-color,box-shadow] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                  current
                    ? // The current change is a card pulled forward, like the rail's current page.
                      "border-border bg-card shadow-(--shadow-card)"
                    : "border-transparent hover:bg-foreground/5",
                )}
              >
                <Icon aria-hidden className="mt-0.5 size-4 text-pending-foreground" />
                <span className="min-w-0">
                  <span className={cn("block truncate", current ? "font-semibold" : "font-medium")}>
                    {i.title}
                  </span>
                  <span className="flex flex-wrap gap-x-2 text-muted-foreground text-xs">
                    <span className="font-medium text-pending-foreground">
                      {OPERATION_SHORT[i.operation]}
                    </span>
                    <span>{packName(i.packType)}</span>
                  </span>
                </span>
                <RelativeTime value={i.createdAt} className="tabular pt-0.5 text-muted-foreground text-xs" />
              </QueueLink>
            </li>
          );
        })}
      </ol>
      {items.length > 1 ? (
        <div className="mt-3 border-rule border-t pt-3">
          <ApproveAllButton count={items.length} quiet />
        </div>
      ) : null}
    </nav>
  );

  const stepper = (
    <div className="flex items-center gap-1">
      <span className="tabular mr-1.5 text-muted-foreground text-sm">
        {index + 1} of {items.length}
      </span>
      {prev ? (
        <QueueLink
          href={itemHref(prev.id)}
          scroll={false}
          aria-label={`Previous: ${prev.title}`}
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
          <ChevronLeftIcon aria-hidden />
        </QueueLink>
      ) : (
        <span aria-hidden className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "opacity-35")}>
          <ChevronLeftIcon />
        </span>
      )}
      {next ? (
        <QueueLink
          href={itemHref(next.id)}
          scroll={false}
          aria-label={`Next: ${next.title}`}
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
          <ChevronRightIcon aria-hidden />
        </QueueLink>
      ) : (
        <span aria-hidden className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "opacity-35")}>
          <ChevronRightIcon />
        </span>
      )}
    </div>
  );

  const reasonLabel = pendingReasonLabel(item.reason, item.diff);
  const review = (
    // The change under review: a sheet of card stock laid on the desk beside the queue.
    <section
      key={item.id}
      id={item.id}
      aria-labelledby="review-title"
      className="min-w-0 rounded-xl border border-border bg-card px-5 pt-4 pb-6 shadow-(--shadow-card) sm:px-8 sm:pt-5 sm:pb-8 [--form-surface:var(--card)]"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-rule border-b pb-3">
        <p className="flex items-center gap-2 text-muted-foreground text-sm">
          <PackIcon name={pack?.icon ?? ""} className="size-4 text-primary" />
          {packName(item.packType)}
        </p>
        {stepper}
      </div>
      <div className="flex min-w-0 items-center gap-4">
        {mark}
        <ReviewHeading className="t-page min-w-0 rounded-sm text-[clamp(1.75rem,3vw,2.25rem)] outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4">
          {item.operation === "create" ? (
            item.title
          ) : (
            <Link href={`/records/${item.recordId}`} className="hover:underline">
              {item.title}
            </Link>
          )}
        </ReviewHeading>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex h-6 items-center gap-1.5 rounded-sm bg-pending-surface px-2 font-semibold text-pending-foreground text-xs">
          <span aria-hidden className="size-1.5 rounded-full bg-pending" />
          {OPERATION_LABEL[item.operation]}
        </span>
        {reasonLabel ? <span className="text-muted-foreground">{reasonLabel}</span> : null}
        <span className="flex flex-wrap items-center gap-x-2 text-xs">
          <Provenance actor="agent" detail={item.actorDetail} />
          <RelativeTime value={item.createdAt} className="tabular text-muted-foreground" />
        </span>
      </div>
      <div className="mt-7">
        <InboxItemActions
          item={{
            id: item.id,
            operation: item.operation,
            title: item.title,
            currentData: item.currentData,
            proposedData: item.proposedData,
          }}
          schema={schema}
          sections={formSections}
          hints={packDef?.fieldHints}
          keywordFields={packDef?.keywordFields}
          nextHref={after ? itemHref(after.id) : "/suggestions"}
        >
          {item.operation === "archive" ? (
            <p className="text-base">
              Archive this record. It leaves your collections and search; you can restore it later.
            </p>
          ) : item.proposedData === null ? (
            <p className="text-base">
              The record changed or the pack was updated since this was suggested, so it can’t be previewed.
              Reject it and ask your assistant again.
            </p>
          ) : (
            <DiffView
              diff={item.diff}
              variant={item.operation === "create" ? "new" : "changes"}
              order={order}
              labels={schema ? fieldLabels(schema) : undefined}
            />
          )}
        </InboxItemActions>
      </div>
      <p className="mt-6 text-muted-foreground text-xs max-lg:hidden">
        Keyboard: <kbd>J</kbd> next, <kbd>K</kbd> previous, <kbd>A</kbd> approve, <kbd>E</kbd> edit and
        approve, <kbd>R</kbd> reject.
      </p>
    </section>
  );

  return (
    <div>
      <PageHeader
        title="Suggestions"
        count={items.length}
        countLabel={items.length === 1 ? "change" : "changes"}
        description="Changes your assistant suggested. Nothing here is saved until you approve it."
      />
      <InboxKeys
        prevHref={prev ? itemHref(prev.id) : null}
        nextHref={next ? itemHref(next.id) : null}
        ids={items.map((i) => i.id)}
        currentId={item.id}
      />
      {/* Phones: the change under review first, then the rest of the queue. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-12 lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]">
        <div className="max-lg:order-last lg:sticky lg:top-6 lg:self-start">{queue}</div>
        {review}
      </div>
    </div>
  );
}
