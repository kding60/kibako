import { dayPhrase, getField, relativeDays, todayNumber } from "@core/vault/view";
import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import { useContext, useId, useState, useTransition } from "react";
import { ViewHostContext } from "../host.ts";
import type { PatchFieldFn } from "../types.ts";
import {
  type ChecklistKeys,
  dueInDays,
  formatQuantity,
  normalizeChecklist,
  orderByDue,
  SCALE_FACTORS,
  type ScaleFactor,
  scaleQuantity,
  toggleChecked,
} from "../utils/checklist.ts";
import { toFiniteNumber } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface ChecklistBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: ChecklistKeys & { title?: string; field: string; scalable?: boolean; servings_field?: string };
  data: Record<string, unknown>;
  /** Saves a ticked item. Without it, checked_key state is read-only. */
  patchField?: PatchFieldFn;
  /** "Today" for due dates (`due_key`), in the viewer's zone. */
  now: Date;
  timeZone: string;
}

/** "due Friday" / "was due 3 days ago" (overdue: amber, waiting on the person) / nothing when done. */
function DueNote({ days, done, today }: { days: number | undefined; done: boolean; today: number }) {
  if (days === undefined || done) return null;
  const overdue = days < 0;
  return (
    <span
      className={cn(
        "ml-2 whitespace-nowrap text-xs",
        overdue ? "font-semibold text-pending-foreground" : "text-muted-foreground",
      )}
    >
      {overdue ? `was due ${relativeDays(days)}` : `due ${dayPhrase(days, today)}`}
    </span>
  );
}

function factorLabel(f: number): string {
  return f === 0.5 ? "½×" : `${f}×`;
}

export function ChecklistBlock({ block, data, level, patchField, now, timeZone }: ChecklistBlockProps) {
  const persisted = block.checked_key !== undefined;
  const stored = getField(data, block.field);
  // What a tick makes of the stored array, shown until the note itself changes.
  const [optimistic, setOptimistic] = useState<{ from: unknown; next: unknown[] } | null>(null);
  const value = optimistic && optimistic.from === stored ? optimistic.next : stored;
  const today = block.due_key ? todayNumber({ now, timeZone }) : 0;
  const normalized = normalizeChecklist(value, block);
  // With due dates the list reads as a to-do list: overdue first, then soonest, undated, done last.
  const items = block.due_key ? orderByDue(normalized, today) : normalized;
  const [ephemeral, setEphemeral] = useState<Record<number, boolean>>({});
  const [factor, setFactor] = useState<ScaleFactor>(1);
  const [pending, startTransition] = useTransition();
  const { notify } = useContext(ViewHostContext);
  const groupId = useId();
  // With a servings count the scaler speaks in portions ("Serves 1 / 2 / 4 / 8"), not multipliers.
  const servings = block.servings_field ? toFiniteNumber(getField(data, block.servings_field)) : undefined;
  const base = servings !== undefined && servings > 0 ? servings : undefined;

  if (items.length === 0) return null;

  const toggle = (index: number) => {
    if (!persisted) {
      setEphemeral((s) => ({ ...s, [index]: !s[index] }));
      return;
    }
    if (!patchField || !block.checked_key) return;
    const next = toggleChecked(value, index, block.checked_key);
    if (!next) return;
    setOptimistic({ from: stored, next });
    startTransition(async () => {
      // The item alone, not the list: an earlier tick may not have reached the note yet.
      const res = await patchField(block.field, next[index], index);
      if (!res.ok) {
        setOptimistic(null);
        notify(res.message);
      }
    });
  };

  const scaler = block.scalable ? (
    <div className="flex items-center gap-2.5">
      {base !== undefined ? (
        <span id={`${groupId}-label`} className="text-muted-foreground text-sm">
          Serves
        </span>
      ) : null}
      {/* biome-ignore lint/a11y/useSemanticElements: segmented control of toggle buttons */}
      <div
        role="group"
        {...(base !== undefined
          ? { "aria-labelledby": `${groupId}-label` }
          : { "aria-label": "Scale quantities" })}
        className="flex rounded-md border border-input bg-card p-[3px]"
      >
        {SCALE_FACTORS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={factor === f}
            onClick={() => setFactor(f)}
            className={cn(
              "tabular h-9 min-w-10 rounded-sm px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-7 sm:min-w-9",
              factor === f
                ? "bg-foreground font-semibold text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {base !== undefined ? formatQuantity(base * f) : factorLabel(f)}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <BlockFrame level={level} title={block.title} aside={base === undefined ? scaler : undefined}>
      {base !== undefined ? (
        <div className="mb-3 space-y-1.5">
          {scaler}
          <p className="text-muted-foreground text-xs empty:hidden" aria-live="polite">
            {factor !== 1
              ? `Quantities for ${formatQuantity(base * factor)}. As written they serve ${formatQuantity(base)}.`
              : null}
          </p>
        </div>
      ) : null}
      <ul className={cn("space-y-0.5", pending && "opacity-80")}>
        {items.map((item) => {
          const checked = persisted ? item.checked : (ephemeral[item.index] ?? false);
          const disabled = persisted && !patchField;
          const id = `${groupId}-${item.index}`;
          const qty =
            item.quantity !== undefined ? formatQuantity(scaleQuantity(item.quantity, factor)) : undefined;
          return (
            <li key={item.index}>
              <label
                htmlFor={id}
                className={cn(
                  "group -mx-1.5 flex cursor-pointer items-start gap-2.5 rounded-md px-1.5 py-2 hover:bg-foreground/5 sm:py-1.5 group-data-[follow=on]/follow:py-2.5 group-data-[follow=on]/follow:text-lg",
                  disabled && "cursor-default hover:bg-transparent",
                )}
              >
                <input
                  id={id}
                  type="checkbox"
                  className="peer sr-only"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggle(item.index)}
                />
                <span
                  aria-hidden
                  className={cn(
                    "mt-[0.1875rem] flex size-4 group-data-[follow=on]/follow:mt-1.5 shrink-0 items-center justify-center rounded-sm border border-input bg-card peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                    checked && "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {checked ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
                </span>
                <span className={cn("min-w-0 flex-1", checked && "text-muted-foreground line-through")}>
                  {qty !== undefined ? (
                    <span className="tabular mr-1 font-semibold" data-testid="checklist-quantity">
                      {qty}
                      {item.unit ? ` ${item.unit}` : ""}
                    </span>
                  ) : null}
                  {item.label}
                  {item.note ? <span className="text-muted-foreground">, {item.note}</span> : null}
                  {block.due_key ? (
                    <DueNote days={dueInDays(item.due, today)} done={checked} today={today} />
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </BlockFrame>
  );
}
