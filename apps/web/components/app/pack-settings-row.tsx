"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { updatePackSettingsAction } from "@/lib/actions/settings";
import { useDemo } from "./demo";
import { PackIcon } from "./pack-icon";

type Mode = "auto" | "suggest" | "explicit";

const MODE_HELP: Record<Mode, string> = {
  auto: "Save right away",
  suggest: "Ask me first (Inbox)",
  explicit: "Only when I say so",
};

export function PackSettingsRow({
  packType,
  displayName,
  description,
  icon,
  enabled,
  captureMode,
  defaultCaptureMode,
  captureModeOverridden,
}: {
  packType: string;
  displayName: string;
  description: string;
  icon: string;
  enabled: boolean;
  captureMode: Mode;
  defaultCaptureMode: Mode;
  captureModeOverridden: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [on, setOn] = useState(enabled);
  const [mode, setMode] = useState<string>(captureModeOverridden ? captureMode : "");
  const demo = useDemo();

  const save = (update: { enabled?: boolean; captureMode?: Mode | null }, rollback: () => void) =>
    startTransition(async () => {
      const res = await updatePackSettingsAction({ packType, ...update });
      if (!res.ok) {
        rollback();
        if (!demo.refused(res.error)) toast.error(res.error.message);
        return;
      }
      router.refresh();
    });

  return (
    <li className="grid grid-cols-[auto_1fr] items-start gap-x-3.5 gap-y-3 py-5 first:pt-1 sm:grid-cols-[auto_1fr_auto_auto] sm:gap-x-5">
      <PackIcon name={icon} className="mt-1 size-[1.125rem] text-primary" />
      <div className="min-w-0">
        <p className="font-semibold text-base">{displayName}</p>
        <p className="mt-0.5 max-w-[44ch] text-muted-foreground">{description}</p>
      </div>
      <div className="col-start-2 flex flex-col gap-1 sm:col-start-auto">
        <label htmlFor={`${id}-mode`} className="t-label">
          When your assistant saves
        </label>
        <select
          id={`${id}-mode`}
          value={mode}
          aria-busy={pending || undefined}
          onChange={(e) => {
            // The select is controlled: in the demo the choice snaps back and the dialog explains.
            if (demo.readOnly) return demo.prompt();
            const prev = mode;
            setMode(e.target.value);
            save({ captureMode: (e.target.value || null) as Mode | null }, () => setMode(prev));
          }}
          className="field sm:w-60"
        >
          <option value="">Default: {MODE_HELP[defaultCaptureMode].toLowerCase()}</option>
          {(Object.keys(MODE_HELP) as Mode[]).map((m) => (
            <option key={m} value={m}>
              {MODE_HELP[m]}
            </option>
          ))}
        </select>
      </div>
      <div className="col-start-2 flex items-center gap-2.5 sm:col-start-auto sm:mt-[1.4375rem] sm:h-9">
        <Switch
          id={`${id}-on`}
          checked={on}
          readOnly={pending}
          aria-busy={pending || undefined}
          onCheckedChange={(checked) => {
            if (demo.readOnly) return demo.prompt();
            setOn(checked);
            save({ enabled: checked }, () => setOn(!checked));
          }}
        />
        <label htmlFor={`${id}-on`} className="w-6 text-sm">
          {on ? "On" : "Off"}
        </label>
      </div>
    </li>
  );
}
