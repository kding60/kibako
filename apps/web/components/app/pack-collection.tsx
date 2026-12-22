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
import { useDemo } from "./demo";

/** Client island for a pack collection: wires card/table actions to server actions. */
export function PackCollection({
  records,
  config,
  layout,
  pack,
  preserveOrder,
  now,
  timeZone,
  packNames,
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
  /** Pack display names by type (the topics layout's headings). */
  packNames?: Record<string, string>;
}) {
  const router = useRouter();
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();

  const actions = useMemo<ViewActions>(() => {
    // A refusal the server sends anyway (spec 09) opens the demo dialog instead of an error toast.
    const quietIfRefused = <T extends { ok: boolean }>(res: T) =>
      !res.ok && "error" in res && demo.refused(res.error) ? { ok: true as const } : res;
    const handle = createActionHandler({
      navigate: (href) => router.push(href),
      openExternal: (href) => window.open(href, "_blank", "noopener,noreferrer"),
      patchField: async (id, ref, value) => quietIfRefused(await patchFieldAction(id, ref, value)),
      archive: async (id) => quietIfRefused(await archiveRecordAction({ id })),
      copy: (text) => navigator.clipboard.writeText(text),
      confirm: (o) => confirm({ ...o, destructive: true }),
      notify: (kind, message) => (kind === "success" ? toast.success(message) : toast.error(message)),
    });
    const onAction: typeof handle = async (action, record) => {
      // Writes from a card or row (bookmark, archive) explain themselves in the demo.
      if (demo.readOnly && (action.type === "patch_field" || action.type === "delete")) return demo.prompt();
      return handle(action, record);
    };
    return {
      onAction,
      onOpen: (record) => router.push(`/records/${encodeURIComponent(record.id)}`),
    };
  }, [router, confirm, demo]);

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
        packNames={packNames}
      />
      {dialog}
    </>
  );
}
