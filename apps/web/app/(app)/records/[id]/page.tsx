import { RELATED_FIELD } from "@core/domain";
import { defaultPacks } from "@core/packs";
import { InboxIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { AddEntryButton } from "@/components/app/add-entry-button";
import { BackLink } from "@/components/app/back-link";
import { ContextToggle } from "@/components/app/context-toggle";
import { Provenance } from "@/components/app/provenance";
import { type Connection, RecordConnections } from "@/components/app/record-connections";
import { RecordNotFoundMessage } from "@/components/app/record-not-found";
import { RecordToolbar } from "@/components/app/record-toolbar";
import { RelativeTime } from "@/components/app/relative-time";
import { CatalogueCoverFigure } from "@/components/views/catalogue-cover-figure";
import { DetailPageRenderer } from "@/components/views/detail-page-renderer";
import { RecordMark } from "@/components/views/record-mark";
import { removeCoverAction } from "@/lib/actions/covers";
import { refreshLinkPreviewAction } from "@/lib/actions/link-previews";
import { patchFieldAction } from "@/lib/actions/records";
import { getCoverService, getLinkPreviewService, getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import { loadPackSchema, loadPackSettings, loadPackView } from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { getTimeZone } from "@/lib/server/time-zone";
import { coverFace } from "@/lib/view-utils/card";
import { editListHref, resolveFormSections } from "@/lib/view-utils/form-layout";
import { unwrap } from "@/lib/view-utils/result";
import { revisionAction, revisionSummary } from "@/lib/view-utils/revisions";
import { evaluateSignals } from "@/lib/view-utils/signals";

export const dynamic = "force-dynamic";

// One read per request, shared by the page and its <title>.
const loadRecord = cache(async (id: string) => {
  const user = await requireUser();
  return { user, recordR: await getServices(user).records.get(user.id, id) };
});

export async function generateMetadata({ params }: PageProps<"/records/[id]">): Promise<Metadata> {
  const { recordR } = await loadRecord((await params).id);
  return { title: recordR.ok ? recordR.value.title : "Record not found" };
}

export default async function RecordPage({ params }: PageProps<"/records/[id]">) {
  const { id } = await params;
  const { user, recordR } = await loadRecord(id);
  if (!recordR.ok) {
    if (recordR.error.code === "NOT_FOUND") {
      // Rendered inline, not via notFound(): see RecordNotFoundMessage (HTML must carry the text).
      return <RecordNotFoundMessage pendingChangeId={recordR.error.pendingChanges?.[0]?.id} />;
    }
    unwrap(recordR);
    return null;
  }
  const record = recordR.value;
  const [viewR, schemaR, previewR, timeZone, coverR, packsR] = await withTenantBatch(user.id, () =>
    Promise.all([
      loadPackView(user, record.packType),
      loadPackSchema(user, record.packType),
      // The stored preview of the source link (spec 08): a read, never a fetch.
      getLinkPreviewService(user).get(user.id, record.id),
      getTimeZone(),
      // A catalogue cover (Shelf books and shows): a stored link, never a lookup.
      getCoverService(user).get(user.id, record.id),
      // Names and icons of every pack, for "Connected" (shared with the layout's read).
      loadPackSettings(user),
    ]),
  );
  const linkPreview = previewR.ok ? previewR.value : null;
  const catalogueCover = coverR.ok ? coverR.value : null;
  const { view } = unwrap(viewR);
  const schema = unwrap(schemaR);
  const latest = record.recentRevisions[0];
  // "Today" for the strip, due dates and the timeline is the viewer's calendar day.
  const clock = { now: new Date(), timeZone };
  const pendingCount = record.pendingChanges.length;
  // The card's "why now" lines (an overdue follow-up) lead the detail page too.
  // Only the ones with a tone: neutral lines restate what the page below already shows.
  const signalRules = (view.collection.cards?.body ?? []).flatMap((el) =>
    el.type === "signal" ? el.rules : [],
  );
  const signals =
    record.status === "active"
      ? evaluateSignals(
          signalRules.filter((rule) => rule.tone === "accent" || rule.tone === "warn"),
          record,
          clock,
          2,
        )
      : [];
  const cards = view.collection.cards;
  // Memory: whether every assistant is told this at the start of a conversation.
  const contextField = defaultPacks.find((p) => p.type === record.packType)?.agentContext?.field;
  // A timeline that invites its first entries offers a shortcut into that list's section of the
  // edit form (only that section, with a new row).
  const emptyTimeline = view.detail.main.find((b) => b.type === "timeline" && b.empty !== undefined);
  const addEntry =
    record.status === "active" && emptyTimeline?.type === "timeline" ? (
      <AddEntryButton
        label={`Add a ${(emptyTimeline.title ?? "entry").toLowerCase().replace(/s$/, "")}`}
        href={editListHref(record.id, emptyTimeline.field, resolveFormSections(schema.schema, view.form))}
      />
    ) : undefined;
  // Bound server action: serializable across the RSC boundary into the checklist island.
  const patchField = patchFieldAction.bind(null, record.id);
  const refreshPreview = refreshLinkPreviewAction.bind(null, record.id);
  // One list of connected records: this record's own links, then the ones linking here (once each).
  const outgoing = new Set(record.related.map((r) => r.id));
  const connections: Connection[] = [
    ...record.related.map((r) => ({ ...r, direction: "out" as const })),
    ...record.linkedFrom.items
      .filter((l) => !outgoing.has(l.id))
      .map((l) => ({ ...l, status: "active" as const, direction: "in" as const })),
  ];
  const packs = Object.fromEntries(
    (packsR.ok ? packsR.value.packs : []).map((p) => [
      p.packType,
      { displayName: p.displayName, icon: p.icon },
    ]),
  );
  const storedLinks = Array.isArray(record.data[RELATED_FIELD])
    ? (record.data[RELATED_FIELD] as { record_id: string; note?: string }[])
    : [];

  return (
    <div>
      {pendingCount > 0 ? (
        <Link
          href={`/suggestions?item=${encodeURIComponent(record.pendingChanges[0]?.id ?? "")}`}
          className="mb-7 flex items-center gap-3 rounded-md border border-pending/35 bg-pending-surface px-4 py-2.5 text-pending-foreground outline-none transition-colors hover:border-pending focus-visible:ring-2 focus-visible:ring-ring"
        >
          <InboxIcon aria-hidden className="size-4 shrink-0" />
          <span>
            <span className="font-medium">
              {pendingCount} suggested {pendingCount === 1 ? "change" : "changes"} to this record
            </span>{" "}
            {pendingCount === 1 ? "is" : "are"} waiting for your review.
          </span>
        </Link>
      ) : null}
      {record.status === "archived" ? (
        <p
          role="status"
          className="mb-7 rounded-md border border-border bg-muted px-4 py-2.5 text-muted-foreground"
        >
          This record is archived. It is hidden from collections and search; restore it to edit it again.
        </p>
      ) : null}
      <DetailPageRenderer
        data={record}
        config={view.detail}
        actions={record.status === "active" ? { patchField, refreshPreview } : undefined}
        linkPreview={linkPreview}
        headerCover={
          catalogueCover ? (
            <CatalogueCoverFigure
              src={catalogueCover.imageUrl}
              credit={catalogueCover.credit}
              sourceUrl={catalogueCover.sourceUrl}
              title={record.title}
              remove={record.status === "active" ? removeCoverAction.bind(null, record.id) : undefined}
            />
          ) : undefined
        }
        signals={signals}
        connections={
          <RecordConnections
            recordId={record.id}
            stored={storedLinks}
            connections={connections.map(({ id, packType, title, status, note, direction }) => ({
              id,
              packType,
              title,
              status,
              note,
              direction,
            }))}
            truncated={record.linkedFrom.truncated}
            packs={packs}
            patchField={record.status === "active" ? patchField : undefined}
          />
        }
        // The card's cover (recipes) opens the page as a hero band; an avatar (people) sits
        // beside the name.
        cover={cards?.cover ? coverFace(cards.cover, record.data, record.title) : undefined}
        leading={
          cards?.header.left?.some((e) => e.type === "avatar") ? (
            <RecordMark cards={cards} record={record} size="xl" />
          ) : undefined
        }
        addEntry={addEntry}
        now={clock.now}
        timeZone={clock.timeZone}
        meta={<BackLink href={`/packs/${record.packType}`}>{schema.display_name}</BackLink>}
        // Who touched the record last: the dashboard's promise is that every change is attributed.
        footer={
          <p className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            {latest ? (
              <span>
                Last change:{" "}
                <Provenance
                  actor={latest.actor}
                  detail={latest.actorDetail}
                  approvedVia={latest.approvedVia}
                />{" "}
                {revisionAction(latest)}, <RelativeTime value={latest.createdAt} className="tabular" />
              </span>
            ) : null}
            <span>
              Filed <RelativeTime value={record.createdAt} className="tabular" />
            </span>
          </p>
        }
        toolbar={
          <>
            {contextField && record.status === "active" ? (
              <ContextToggle
                recordId={record.id}
                field={contextField}
                on={record.data[contextField] === true}
              />
            ) : null}
            <RecordToolbar
              recordId={record.id}
              title={record.title}
              status={record.status}
              latestRevision={latest ? { id: latest.id, summary: revisionSummary(latest) } : null}
            />
          </>
        }
      />
    </div>
  );
}
