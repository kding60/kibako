"use client";

import { CheckCheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { approveAllPendingAction } from "@/lib/actions/pending";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";

export function ApproveAllButton({
  count,
  packType,
  quiet,
}: {
  count: number;
  packType?: string;
  /** De-emphasised (the Inbox queue's footer): a ghost button, so each change's Approve stays primary. */
  quiet?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();
  // Ask first, outside the transition (a dialog opened inside an async transition never appears).
  const run = async () => {
    const ok = await confirm({
      title: `Approve all ${count} changes?`,
      description: "Each change is applied in order, oldest first. Any that no longer fit are set aside.",
      confirmLabel: "Approve all",
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await approveAllPendingAction(packType ? { packType } : {});
      router.refresh();
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(res.error.message);
        return;
      }
      if (res.failed.length === 0) toast.success(`Approved ${res.approved}.`);
      else
        toast.warning(`Approved ${res.approved}; ${res.failed.length} could not be applied.`, {
          description: res.failed.map((f) => f.error.message).join(" "),
        });
    });
  };
  return (
    <>
      <Button
        onClick={demo.guard(run)}
        busy={pending}
        disabled={count === 0}
        size="sm"
        variant={quiet ? "ghost" : "outline"}
        className={quiet ? "text-muted-foreground" : undefined}
      >
        <CheckCheckIcon aria-hidden /> Approve all{quiet ? ` ${count}` : ""}
      </Button>
      {dialog}
    </>
  );
}
