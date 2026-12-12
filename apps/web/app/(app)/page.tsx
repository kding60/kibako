import type { Metadata } from "next";
import Link from "next/link";
import { ActivityList } from "@/components/app/activity-list";
import { EmptyState } from "@/components/app/empty-state";
import { PackIcon } from "@/components/app/pack-icon";
import { PageHeader } from "@/components/app/page-header";
import { RelativeTime } from "@/components/app/relative-time";
import { buttonVariants } from "@/components/ui/button";
import { LineIcon } from "@/components/views/icons";
import { RecordMark } from "@/components/views/record-mark";
import { getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import {
  loadCountsByPack,
  loadFieldLabels,
  loadPackSettings,
  loadPackView,
  loadPendingCount,
} from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { getTimeZone } from "@/lib/server/time-zone";
import { cn } from "@/lib/utils";
import { OPERATION_LABEL } from "@/lib/view-utils/pending";
import { unwrap } from "@/lib/view-utils/result";
import { collectHighlights } from "@/lib/view-utils/signals";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home" };

const PENDING_SHOWN = 4;

export default async function HomePage() {
  const user = await requireUser();
  const services = getServices(user);
  const { packs, counts, pending, waiting, activity, timeZone, sources, labels } = await withTenantBatch(
    user.id,
    async () => {
      const [settingsR, countsR, pendingR, pendingListR, activityR, timeZone] = await Promise.all([
        loadPackSettings(user),
        loadCountsByPack(user),
        loadPendingCount(user),
        services.pending.list(user.id, { status: "pending", limit: PENDING_SHOWN }),
        services.history.recentActivity(user.id, 10),
        getTimeZone(),
      ]);
      const packs = unwrap(settingsR).packs;
      const counts = unwrap(countsR);
      const pending = unwrap(pendingR);
      const waiting = unwrap(pendingListR).items;
      const activity = unwrap(activityR).items;
      // "Coming up": each enabled pack's own `collection.highlights` rules (Relationships: follow-ups
      // overdue or due this week, birthdays in the next two), over every active record of the pack, with
      // "today" in the viewer's zone.
      const [labels, sources] = await Promise.all([
        loadFieldLabels(
          user,
          packs.map((p) => p.packType),
        ),
        Promise.all(
          packs
            .filter((p) => p.enabled && (counts[p.packType] ?? 0) > 0)
            .map(async (p) => {
              const { view } = unwrap(await loadPackView(user, p.packType));
              const rules = view.collection.highlights?.rules;
              const records = rules
                ? unwrap(await services.records.listActive(user.id, p.packType)).items
                : [];
              return { packType: p.packType, cards: view.collection.cards, rules, records };
            }),
        ),
      ]);
      return { packs, counts, pending, waiting, activity, timeZone, sources, labels };
    },
  );
  const packMap = Object.fromEntries(
    packs.map((p) => [
      p.packType,
      { displayName: p.displayName, icon: p.icon, fieldLabels: labels[p.packType] },
    ]),
  );
  const clock = { now: new Date(), timeZone };
  const highlights = collectHighlights(sources, clock, 6);
  const cardsOf = Object.fromEntries(sources.map((s) => [s.packType, s.cards]));
  const total = packs.reduce((n, p) => n + (counts[p.packType] ?? 0), 0);
  const isNew = total === 0 && activity.length === 0 && pending === 0;

  return (
    <div>
      <PageHeader
        title="Home"
        description={
          isNew
            ? "Nothing filed yet. Connect your assistant and it starts keeping notes for you."
            : "What your assistant has filed for you, and what is waiting on you."
        }
      />

      {/* One source order for every width: what is waiting, what is worth a look, where things are
          kept, then the log. From lg up the first and last share the main column and "Coming up"
          stands beside them; below that it runs in the same order, so a phone shows the two things
          that need you before ten rows of history. */}
      <div
        className={cn(
          "grid gap-x-16 gap-y-11",
          highlights.length > 0 && "lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_1fr]",
        )}
      >
        {pending > 0 ? (
          <section
            aria-labelledby="waiting-heading"
            className="min-w-0 self-start rounded-lg border border-pending/35 bg-pending-surface text-pending-foreground"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
              <h2 id="waiting-heading" className="t-section">
                {pending} {pending === 1 ? "change is" : "changes are"} waiting for your review
              </h2>
              <Link href="/suggestions" className={buttonVariants({ variant: "outline", size: "sm" })}>
                Review suggestions
              </Link>
            </div>
            <ul className="border-pending/25 border-t">
              {waiting.map((item) => (
                <li key={item.id} className="border-pending/20 border-b last:border-b-0">
                  <Link
                    href={`/suggestions?item=${encodeURIComponent(item.id)}`}
                    className="flex items-baseline gap-3 px-5 py-3 outline-none transition-colors last:rounded-b-lg hover:bg-pending/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:py-2.5"
                  >
                    <span className="min-w-0 flex-1 sm:truncate">
                      <span className="font-semibold text-foreground max-sm:block">{item.title}</span>
                      <span className="sm:ml-2.5">
                        {OPERATION_LABEL[item.operation]} in{" "}
                        {packMap[item.packType]?.displayName ?? item.packType}
                      </span>
                    </span>
                    <RelativeTime value={item.createdAt} className="tabular shrink-0 text-xs" />
                  </Link>
                </li>
              ))}
            </ul>
            {pending > waiting.length ? (
              <p className="border-pending/20 border-t px-5 py-2.5 text-xs">
                and {pending - waiting.length} more in Suggestions
              </p>
            ) : null}
          </section>
        ) : null}

        {highlights.length > 0 ? (
          <section
            aria-labelledby="look-heading"
            className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1"
          >
            <h2 id="look-heading" className="t-section mb-1">
              Coming up
            </h2>
            {/* Two across on a tablet, where one column would leave half the page blank. */}
            <ul className="grid border-rule border-b sm:max-lg:grid-cols-2 sm:max-lg:gap-x-10">
              {highlights.map((h) => (
                <li
                  key={`${h.record.id}-${h.signal.text}`}
                  className="border-rule border-t first:border-t-0 sm:max-lg:nth-2:border-t-0"
                >
                  <Link
                    href={`/records/${h.record.id}`}
                    className="-mx-3 flex items-center gap-3 rounded-md px-3 py-3 outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <RecordMark cards={cardsOf[h.record.packType]} record={h.record} size="sm" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate font-semibold">{h.record.title}</span>
                      <span
                        className={cn(
                          "flex items-start gap-1.5 text-sm",
                          h.signal.tone === "warn"
                            ? "text-pending-foreground"
                            : h.signal.tone === "accent"
                              ? "text-primary"
                              : "text-muted-foreground",
                        )}
                      >
                        <LineIcon name={h.signal.icon} />
                        {/* Two lines: a follow-up's due date comes last and must not be cut off. */}
                        <span className="line-clamp-2 first-letter:uppercase">{h.signal.text}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* The rail already lists the packs on desktop; below lg it is behind the Menu button. */}
        {/* A new account sees "Connect your assistant" first; the packs follow it. */}
        <section aria-labelledby="packs-heading" className={cn("min-w-0 lg:hidden", isNew && "order-last")}>
          <h2 id="packs-heading" className="t-section mb-1">
            Packs
          </h2>
          <ul className="grid border-rule border-b sm:grid-cols-2 sm:gap-x-10">
            {packs.map((p) => {
              const count = counts[p.packType] ?? 0;
              return (
                <li key={p.packType} className="border-rule border-t first:border-t-0 sm:nth-2:border-t-0">
                  <Link
                    href={`/packs/${p.packType}`}
                    className="-mx-3 flex min-h-12 items-center gap-3 rounded-md px-3 py-2.5 outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <PackIcon name={p.icon} className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate font-semibold text-base">
                      {p.displayName}
                      {p.enabled ? null : (
                        <span className="ml-2 font-normal text-muted-foreground text-xs">Turned off</span>
                      )}
                    </span>
                    <span className="tabular text-muted-foreground">
                      {count}
                      <span className="sr-only"> records</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        {isNew ? (
          <EmptyState
            title="Connect your assistant"
            illustration="connect"
            action={
              <Link href="/settings#mcp-heading" className={buttonVariants({ size: "sm" })}>
                Show me how
              </Link>
            }
          >
            Add this server to Claude or another MCP client, then say “remember that…”. Records appear here as
            they are filed, and you can always add one yourself from a pack.
          </EmptyState>
        ) : (
          <section aria-labelledby="activity-heading" className="min-w-0 lg:col-start-1">
            <div className="mb-1 flex items-baseline justify-between gap-4">
              <h2 id="activity-heading" className="t-section">
                Recent activity
              </h2>
              <Link
                href="/activity"
                className="link -my-1 rounded-sm py-1 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                All activity
              </Link>
            </div>
            <ActivityList items={activity} packs={packMap} />
          </section>
        )}
      </div>
    </div>
  );
}
