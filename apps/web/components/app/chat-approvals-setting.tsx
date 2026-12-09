"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { updateUserSettingsAction } from "@/lib/actions/settings";
import { useDemo } from "./demo";

/**
 * Opt-in for approving suggestions from an MCP Apps chat card (resolve_pending). Off by default:
 * the server cannot tell a click on the card's button from the assistant calling the tool itself.
 */
export function ChatApprovalsSetting({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [on, setOn] = useState(enabled);
  const demo = useDemo();

  return (
    <div className="flex items-start justify-between gap-8">
      <div className="min-w-0">
        <label htmlFor={id} className="font-semibold text-base">
          Allow approving suggestions from chat
        </label>
        <p id={`${id}-help`} className="mt-1 max-w-[60ch] text-muted-foreground">
          Lets chat apps that show a preview card (e.g. Claude) offer Approve and Reject buttons for changes
          waiting in your Inbox. When this is off, you approve suggestions here in the Inbox only.
        </p>
        <p className="mt-2 max-w-[60ch] text-muted-foreground">
          <span className="font-semibold text-foreground">The risk:</span> this server cannot tell your click
          from the assistant pressing the button itself, so an assistant could approve its own suggestions.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2.5 pt-0.5">
        <Switch
          id={id}
          aria-describedby={`${id}-help`}
          checked={on}
          // Not `disabled`: a disabled switch would drop keyboard focus the moment it is flipped.
          readOnly={pending}
          aria-busy={pending || undefined}
          onCheckedChange={(checked) => {
            if (demo.readOnly) return demo.prompt();
            setOn(checked);
            startTransition(async () => {
              const res = await updateUserSettingsAction({ allowChatApprovals: checked });
              if (!res.ok) {
                setOn(!checked);
                if (!demo.refused(res.error)) toast.error(res.error.message);
                return;
              }
              router.refresh();
            });
          }}
        />
        <span aria-hidden className="w-6 text-sm">
          {on ? "On" : "Off"}
        </span>
      </div>
    </div>
  );
}
