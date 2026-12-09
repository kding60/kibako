"use client";

import { ArchiveIcon, ArchiveRestoreIcon, HistoryIcon, PencilIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { revertRevisionAction } from "@/lib/actions/history";
import { archiveRecordAction, restoreRecordAction } from "@/lib/actions/records";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";
import { takeReturnFocus } from "./record-edit";

export interface ToolbarRevision {
  id: string;
  summary: string;
}

/** Edit · Undo · History · Archive/Restore for a record page. */
export function RecordToolbar({
  recordId,
  title,
  status,
  latestRevision,
}: {
  recordId: string;
  title: string;
  status: "active" | "archived";
  latestRevision: ToolbarRevision | null;
}) {
  const router = useRouter();
  // Coming back from the edit page (saved or cancelled), focus returns to the link that opened it.
  const editRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (takeReturnFocus(recordId)) editRef.current?.focus();
  }, [recordId]);
  const [pending, startTransition] = useTransition();
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();

  const undo = (revisionId: string, label: "Undone" | "Redone") =>
    startTransition(async () => {
      const res = await revertRevisionAction({ recordId, revisionId });
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(res.error.message);
        return;
      }
      router.refresh();
      const redoId = res.revisionId;
      toast.success(label, {
        description: label === "Undone" ? latestRevision?.summary : undefined,
        action: redoId
          ? {
              label: label === "Undone" ? "Redo" : "Undo",
              onClick: () => undo(redoId, label === "Undone" ? "Redone" : "Undone"),
            }
          : undefined,
      });
    });

  // Ask first, outside the transition: a state update made inside an async transition is held until
  // the transition ends, so a dialog opened from within it would never appear.
  const archive = async () => {
    const ok = await confirm({
      title: `Archive ${title}?`,
      description: "It disappears from collections and search. You can restore it here at any time.",
      confirmLabel: "Archive",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await archiveRecordAction({ id: recordId });
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(res.error.message);
      } else {
        toast.success(`Archived ${title}.`);
        router.refresh();
      }
    });
  };

  const restore = () =>
    startTransition(async () => {
      const res = await restoreRecordAction({ id: recordId });
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(res.error.message);
      } else {
        toast.success(`Restored ${title}.`);
        router.refresh();
      }
    });

  return (
    <>
      {status === "active" ? (
        <Link
          ref={editRef}
          href={`/records/${recordId}/edit`}
          onClick={demo.guardLink}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <PencilIcon aria-hidden /> Edit
        </Link>
      ) : null}
      {latestRevision ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={demo.guard(() => undo(latestRevision.id, "Undone"))}
          busy={pending}
          title={`Undo: ${latestRevision.summary}`}
        >
          <Undo2Icon aria-hidden /> Undo
        </Button>
      ) : null}
      <Link
        href={`/records/${recordId}/history`}
        className={buttonVariants({ variant: "ghost", size: "sm" })}
      >
        <HistoryIcon aria-hidden /> History
      </Link>
      {status === "active" ? (
        <Button variant="ghost" size="sm" onClick={demo.guard(archive)} busy={pending}>
          <ArchiveIcon aria-hidden /> Archive
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={demo.guard(restore)} busy={pending}>
          <ArchiveRestoreIcon aria-hidden /> Restore
        </Button>
      )}
      {dialog}
    </>
  );
}
