"use client";

import type { CollectionSpec } from "@core/domain";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { toast } from "sonner";
import { createActionHandler } from "@/components/views/actions";
import { CollectionRenderer } from "@/components/views/collection-renderer";
import type { ViewActions, ViewRecord } from "@/components/views/types";
import { archiveRecordAction, patchFieldAction } from "@/lib/actions/records";
import { useConfirm } from "./confirm-dialog";

/** Client island for a pack collection: wires card/table actions to server actions. */
export function PackCollection({
  records,
  config,
  layout,
  pack,
  preserveOrder,
  now,
  timeZone,
}: {
  records: ViewRecord[];
  config: CollectionSpec;
  layout: string | null;
  pack: { type: string; displayName: string };
  preserveOrder?: boolean;
  /** Server render time (ISO): relative dates and card signals use it on both server and client. */
  now: string;
  /** The viewer's IANA zone (from the `tz` cookie): "today" for signals and sections. */
  timeZone?: string;
}) {
  const router = useRouter();
  const [dialog, confirm] = useConfirm();

  const actions = useMemo<ViewActions>(() => {
    const onAction = createActionHandler({
      navigate: (href) => router.push(href),
      openExternal: (href) => window.open(href, "_blank", "noopener,noreferrer"),
      patchField: (id, ref, value) => patchFieldAction(id, ref, value),
      archive: (id) => archiveRecordAction({ id }),
      copy: (text) => navigator.clipboard.writeText(text),
      confirm: (o) => confirm({ ...o, destructive: true }),
      notify: (kind, message) => (kind === "success" ? toast.success(message) : toast.error(message)),
    });
    return {
      onAction,
      onOpen: (record) => router.push(`/records/${encodeURIComponent(record.id)}`),
    };
  }, [router, confirm]);

  return (
    <>
      <CollectionRenderer
        records={records}
        config={config}
        layout={layout}
        pack={pack}
        actions={actions}
        preserveOrder={preserveOrder}
        now={new Date(now)}
        timeZone={timeZone}
      />
      {dialog}
    </>
  );
}
