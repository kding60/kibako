"use client";

import { PinIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { patchFieldAction } from "@/lib/actions/records";
import { useDemo } from "./demo";

/** Record page: whether every connected assistant is told this at the start of a conversation. */
export function ContextToggle({ recordId, field, on }: { recordId: string; field: string; on: boolean }) {
  const router = useRouter();
  const demo = useDemo();
  const [pending, startTransition] = useTransition();
  const toggle = () =>
    startTransition(async () => {
      const res = await patchFieldAction(recordId, `data.${field}`, !on);
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(res.error.message);
        return;
      }
      toast.success(
        on
          ? "Your assistants will look this up when it comes up."
          : "Your assistants will be told this at the start of every conversation.",
      );
      router.refresh();
    });
  return (
    <Button variant="ghost" size="sm" aria-pressed={on} busy={pending} onClick={demo.guard(toggle)}>
      <PinIcon aria-hidden className={on ? "text-primary" : undefined} fill={on ? "currentColor" : "none"} />
      Always know
    </Button>
  );
}
