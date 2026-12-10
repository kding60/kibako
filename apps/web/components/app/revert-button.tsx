"use client";

import { RotateCcwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { revertRevisionAction } from "@/lib/actions/history";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";

/** "Revert to before this". A stale target (newer revisions exist) asks before discarding them. */
export function RevertButton({ recordId, revisionId }: { recordId: string; revisionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();

  const run = (discardNewer: boolean) =>
    startTransition(async () => {
      const res = await revertRevisionAction({ recordId, revisionId, discardNewer });
      if (res.ok) {
        toast.success(res.status === "archived" ? "Reverted: the record is archived again." : "Reverted.");
        router.refresh();
        return;
      }
      if (res.error.code === "CONFLICT" && !discardNewer) {
        const newer = res.error.newerCount ?? res.error.newerRevisions?.length ?? 0;
        const ok = await confirm({
          title: "Also undo the later changes?",
          description: `${newer} newer ${newer === 1 ? "change" : "changes"} will be undone too, because they were made on top of this one.`,
          confirmLabel: "Revert all",
          destructive: true,
        });
        if (ok) run(true);
        return;
      }
      if (!demo.refused(res.error)) toast.error(res.error.message);
    });

  return (
    <>
      <Button variant="ghost" size="sm" onClick={demo.guard(() => run(false))} busy={pending}>
        <RotateCcwIcon aria-hidden /> Revert to before this
      </Button>
      {dialog}
    </>
  );
}
