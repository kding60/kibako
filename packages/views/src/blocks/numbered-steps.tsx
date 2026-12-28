import { getField } from "@core/vault/view";
import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { useFollowAlong } from "../follow-along.tsx";
import { toStringList } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface NumberedStepsBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; field: string };
  data: Record<string, unknown>;
}

/**
 * The method, set large enough to read from across a counter. In follow-along mode ("Cooking mode")
 * each step is a button: pressing it ticks the step off and the next one is marked as current.
 * The ticks are this page view's only (nothing is saved).
 */
export function NumberedStepsBlock({ block, data, level }: NumberedStepsBlockProps) {
  const steps = toStringList(getField(data, block.field));
  const { on } = useFollowAlong();
  const [done, setDone] = useState<ReadonlySet<number>>(new Set());
  if (steps.length === 0) return null;
  const current = on ? steps.findIndex((_, i) => !done.has(i)) : -1;
  const toggle = (i: number) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <BlockFrame level={level} title={block.title}>
      <ol className="space-y-5 group-data-[follow=on]/follow:space-y-2.5">
        {steps.map((step, i) => {
          const number = (
            <span
              aria-hidden
              className={cn(
                "tabular flex size-8 shrink-0 items-center justify-center rounded-full border border-primary/35 font-heading font-medium text-base text-primary leading-none",
                "group-data-[follow=on]/follow:size-10 group-data-[follow=on]/follow:text-lg",
                done.has(i) && on && "border-transparent bg-primary text-primary-foreground",
              )}
            >
              {done.has(i) && on ? <CheckIcon className="size-4" strokeWidth={2.5} /> : i + 1}
            </span>
          );
          const text = (
            <span
              className={cn(
                "block max-w-(--measure) pt-0.5 text-[1.125rem] leading-[1.75rem]",
                "group-data-[follow=on]/follow:text-[1.375rem] group-data-[follow=on]/follow:leading-[2.125rem]",
                on && done.has(i) && "text-muted-foreground line-through decoration-foreground/30",
              )}
            >
              {step}
            </span>
          );
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps are positional
            <li key={i} data-item={i}>
              {on ? (
                <button
                  type="button"
                  aria-pressed={done.has(i)}
                  aria-current={i === current ? "step" : undefined}
                  onClick={() => toggle(i)}
                  className={cn(
                    "-mx-3 grid w-[calc(100%+1.5rem)] grid-cols-[2.5rem_minmax(0,1fr)] gap-4 rounded-lg border border-transparent px-3 py-3 text-left outline-none transition-[background-color,border-color,box-shadow] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                    i === current
                      ? "border-foreground/25 bg-card shadow-(--shadow-card)"
                      : "hover:bg-foreground/4",
                  )}
                >
                  <span className="sr-only">{`Step ${i + 1}${done.has(i) ? ", done" : ""}: `}</span>
                  {number}
                  {text}
                </button>
              ) : (
                <div className="grid grid-cols-[2rem_minmax(0,1fr)] gap-4">
                  {number}
                  {text}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {on ? (
        <p className="mt-4 text-muted-foreground text-sm">
          Tap a step when it is done; the next one is marked.
        </p>
      ) : null}
    </BlockFrame>
  );
}
