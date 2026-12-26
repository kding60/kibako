import { getField, isPlainObject, openItems, type StripBlock, todayNumber } from "@core/vault/view";
import { cn } from "cn";
import { CheckIcon, PlusIcon } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { buttonClass } from "../chrome/button.ts";
import { ViewHostContext } from "../host.ts";
import type { PatchFieldFn } from "../types.ts";
import { isoDay, ReviewDay } from "./review.tsx";

interface DaysFieldProps {
  spec: Extract<StripBlock, { type: "days" }>;
  data: Record<string, unknown>;
  patchField?: PatchFieldFn;
  now: Date;
  /** The viewer's IANA zone: which day it is. */
  timeZone: string;
}

/** The days of what the person makes or does: one to plan ahead, and today's to note down in one press. */
export function DaysField({ spec: { plan, log }, data, patchField, now, timeZone }: DaysFieldProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {plan ? (
        <ReviewDay
          spec={plan}
          data={data}
          save={patchField && ((task, index) => patchField(plan.field, task, index))}
          now={now}
          timeZone={timeZone}
        />
      ) : null}
      {log ? (
        <DoneToday log={log} plan={plan} data={data} patchField={patchField} now={now} timeZone={timeZone} />
      ) : null}
    </div>
  );
}

function DoneToday({
  log,
  plan,
  data,
  patchField,
  now,
  timeZone,
}: Omit<DaysFieldProps, "spec"> & {
  log: { field: string; label: string };
  plan?: { field: string; what: string };
}) {
  const { notify } = useContext(ViewHostContext);
  const today = todayNumber({ now, timeZone });
  const day = isoDay(today);
  const entries = getField(data, log.field);
  const todays = Array.isArray(entries)
    ? entries.filter((entry) => isPlainObject(entry) && entry.date === day)
    : [];
  // Until the note is read again nothing more can be pressed: it would be written twice.
  const [saving, setSaving] = useState<{ on: object; done: boolean } | null>(null);
  const busy = saving?.on === data;
  const done = busy ? saving.done : todays.length > 0;
  // With words beside the date it is the person's own line, to be changed in the note.
  const fixed = !busy && done && !todays.some((entry) => entry.what === "");

  /** The plans the last press ticked, to be opened again when it is taken back. */
  const ticked = useRef<number[]>([]);

  const press = async () => {
    if (!patchField || busy || fixed) return;
    setSaving({ on: data, done: !done });
    const result = await patchField(log.field, { day, done: !done });
    if (!result.ok) {
      setSaving(null);
      return notify(result.message);
    }
    if (!plan) return;
    // What was planned for today, or before, is done with it.
    const keys = { label_key: "what", date_key: "due", done_key: "done" };
    const due = openItems(getField(data, plan.field), keys, today).flatMap(({ label, days, index }) =>
      label === plan.what && days !== undefined && days <= 0 ? index : [],
    );
    const plans = done ? ticked.current : due;
    ticked.current = done ? [] : due;
    for (const index of plans) {
      const saved = await patchField(plan.field, { what: plan.what, done: !done }, index);
      if (!saved.ok) return notify(saved.message);
    }
  };

  return (
    <button
      type="button"
      aria-pressed={done}
      aria-disabled={busy || fixed}
      disabled={!patchField}
      onClick={() => void press()}
      className={cn(buttonClass.outline, done && "bg-foreground/8")}
    >
      {done ? <CheckIcon aria-hidden /> : <PlusIcon aria-hidden />}
      {log.label} today
    </button>
  );
}
