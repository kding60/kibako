import { dayPhrase, getField, relativeDays, todayNumber } from "@core/vault/view";
import { cn } from "cn";
import {
  type CSSProperties,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { CheckBox } from "../chrome/check-box.tsx";
import { Segmented } from "../chrome/segmented.tsx";
import { useFollowAlong } from "../follow-along.tsx";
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
import { WritingContext } from "../write.tsx";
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
  /** Stands in for the items while they are written. */
  editor?: ReactNode;
  /** The heading, when the editor has that too. */
  heading?: string;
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

const ROW =
  "group -mx-1.5 flex items-start gap-2.5 rounded-md px-1.5 py-2 sm:py-1.5 group-data-[follow=on]/follow:py-2.5 group-data-[follow=on]/follow:text-lg";

function factorLabel(f: number): string {
  return f === 0.5 ? "½×" : `${f}×`;
}

/** An editor with the heading in it, which leaves room under that for what stands there on the page. */
function WithRoom({
  title,
  level,
  under,
  children,
}: {
  title?: string;
  level?: 2 | 3;
  under: ReactNode;
  children: ReactNode;
}) {
  const room = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => setHeight(room.current?.offsetHeight ?? 0), []);
  return (
    <div className="relative" style={{ "--room": `${height}px` } as CSSProperties}>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10">
        <div aria-hidden className="invisible">
          <BlockFrame level={level} title={title}>
            {null}
          </BlockFrame>
        </div>
        <div ref={room} className="pb-3 *:pointer-events-auto">
          {under}
        </div>
      </div>
      {children}
    </div>
  );
}

export function ChecklistBlock({
  block,
  data,
  level,
  patchField,
  now,
  timeZone,
  editor,
  heading,
}: ChecklistBlockProps) {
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

  // Where the words can be written in, only the box ticks; without that, and while cooking, all of the row does.
  const following = useFollowAlong().on;
  const words = useContext(WritingContext) !== null && !following;
  const Row = words ? "div" : "label";
  const Box = words ? "label" : "span";

  if (items.length === 0 && !editor) return null;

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
      <Segmented
        {...(base !== undefined
          ? { "aria-labelledby": `${groupId}-label` }
          : { "aria-label": "Scale quantities" })}
        value={factor}
        onChange={setFactor}
        options={SCALE_FACTORS.map((f) => ({
          value: f,
          name: base !== undefined ? formatQuantity(base * f) : factorLabel(f),
        }))}
      />
    </div>
  ) : null;

  if (editor && heading !== undefined)
    return base === undefined ? (
      editor
    ) : (
      <WithRoom title={heading} level={level} under={scaler}>
        {editor}
      </WithRoom>
    );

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
      {editor}
      <ul hidden={!!editor} className={cn("space-y-0.5", pending && "opacity-80")}>
        {items.map((item) => {
          const checked = persisted ? item.checked : (ephemeral[item.index] ?? false);
          const disabled = persisted && !patchField;
          const id = `${groupId}-${item.index}`;
          const qty =
            item.quantity !== undefined ? formatQuantity(scaleQuantity(item.quantity, factor)) : undefined;
          return (
            <li key={item.index} data-item={item.index}>
              <Row
                className={cn(
                  ROW,
                  disabled ? "cursor-default" : !words && "cursor-pointer hover:bg-foreground/5",
                )}
                {...(words ? {} : { htmlFor: id })}
              >
                <Box
                  className="-my-2 -ml-1.5 flex shrink-0 cursor-pointer rounded-md py-2 pl-1.5"
                  {...(words ? { htmlFor: id } : {})}
                >
                  <input
                    id={id}
                    type="checkbox"
                    className="peer sr-only"
                    checked={checked}
                    disabled={disabled}
                    aria-labelledby={`${id}-words`}
                    onChange={() => toggle(item.index)}
                  />
                  <CheckBox
                    checked={checked}
                    className="mt-[0.1875rem] group-data-[follow=on]/follow:mt-1.5"
                  />
                </Box>
                <span
                  id={`${id}-words`}
                  className={cn("min-w-0 flex-1", checked && "text-muted-foreground line-through")}
                >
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
              </Row>
            </li>
          );
        })}
      </ul>
    </BlockFrame>
  );
}
