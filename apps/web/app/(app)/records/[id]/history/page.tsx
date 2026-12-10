import { diffData } from "@core/domain";
import type { Metadata } from "next";
import { cache } from "react";
import { BackLink } from "@/components/app/back-link";
import { ClockTime } from "@/components/app/clock-time";
import { DiffView } from "@/components/app/diff-view";
import { PageHeader } from "@/components/app/page-header";
import { Provenance } from "@/components/app/provenance";
import { RecordNotFoundMessage } from "@/components/app/record-not-found";
import { RelativeTime } from "@/components/app/relative-time";
import { RevertButton } from "@/components/app/revert-button";
import { Pill } from "@/components/views/fields/badge";
import { getServices } from "@/lib/server/container";
import { loadPackSchema } from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { getTimeZone } from "@/lib/server/time-zone";
import { unwrap } from "@/lib/view-utils/result";
import { offersRevertToBefore, operationPhrase } from "@/lib/view-utils/revisions";
import { fieldLabels } from "@/lib/view-utils/schema-form";

export const dynamic = "force-dynamic";

// One read per request, shared by the page and its <title>.
const loadRecord = cache(async (id: string) => {
  const user = await requireUser();
  return { user, recordR: await getServices(user).records.get(user.id, id) };
});

export async function generateMetadata({ params }: PageProps<"/records/[id]/history">): Promise<Metadata> {
  const { recordR } = await loadRecord((await params).id);
  return { title: recordR.ok ? `History of ${recordR.value.title}` : "Record not found" };
}

export default async function HistoryPage({ params }: PageProps<"/records/[id]/history">) {
  const { id } = await params;
  const { user, recordR } = await loadRecord(id);
  if (!recordR.ok) {
    if (recordR.error.code === "NOT_FOUND") {
      return <RecordNotFoundMessage pendingChangeId={recordR.error.pendingChanges?.[0]?.id} />;
    }
    unwrap(recordR);
    return null;
  }
  const services = getServices(user);
  const [historyR, timeZone, schemaR] = await Promise.all([
    services.history.list(user.id, id, { limit: 200 }),
    getTimeZone(),
    loadPackSchema(user, recordR.value.packType),
  ]);
  const labels = schemaR.ok ? fieldLabels(schemaR.value.schema) : undefined;
  if (!historyR.ok) {
    if (historyR.error.code === "NOT_FOUND") {
      return <RecordNotFoundMessage />;
    }
    unwrap(historyR);
    return null;
  }
  const record = recordR.value;
  const revisions = historyR.value.items;

  return (
    <div>
      <PageHeader
        title="History"
        back={<BackLink href={`/records/${id}`}>{record.title}</BackLink>}
        description="Every change to this record, newest first. A revert can be undone too."
      />
      <ol className="-mt-8">
        {revisions.map((r, i) => {
          const diff =
            r.operation === "update" || r.operation === "revert" ? diffData(r.previousData, r.newData) : [];
          return (
            <li
              key={r.id}
              id={r.id}
              className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-3 border-rule border-b py-6 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]"
            >
              <div className="min-w-0">
                <p>
                  <Provenance actor={r.actor} detail={r.actorDetail} approvedVia={r.approvedVia} />{" "}
                  <span className="text-muted-foreground">
                    {operationPhrase(r)}
                    {r.operation === "revert" ? "" : " this record"}
                  </span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-muted-foreground text-xs">
                  {/* The exact moment (viewer's zone), then how long ago that was. */}
                  <ClockTime
                    value={r.createdAt}
                    timeZone={timeZone}
                    withDate
                    className="tabular whitespace-nowrap text-foreground/85"
                  />
                  <RelativeTime value={r.createdAt} className="tabular whitespace-nowrap" />
                  {i === 0 ? <Pill>Current version</Pill> : null}
                </p>
                {/* The row's one action sits with who and when, so the change keeps the full column. */}
                {offersRevertToBefore(r) ? (
                  <div className="mt-2 -ml-3">
                    <RevertButton recordId={id} revisionId={r.id} />
                  </div>
                ) : null}
              </div>
              <div className="min-w-0">
                {r.previousStatus && r.previousStatus !== r.newStatus ? (
                  <p className="text-muted-foreground">
                    Status changed from {r.previousStatus} to {r.newStatus}.
                  </p>
                ) : null}
                {diff.length > 0 ? (
                  <DiffView diff={diff} labels={labels} />
                ) : r.operation === "create" ? (
                  <p className="text-muted-foreground">The record was filed.</p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
