import type { SignalRule } from "@core/domain";
import { cn } from "@/lib/utils";
import { evaluateSignalStrip, type Signal } from "@/lib/view-utils/signals";
import { ViewIcon } from "../icons";
import { BlockFrame } from "./block-frame";

export interface SignalsBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: { title?: string; rules: readonly SignalRule[] };
  data: Record<string, unknown>;
  createdAt?: Date | string;
  now?: Date;
  /** The viewer's IANA zone: whose "today" the lines are relative to. UTC when missing. */
  timeZone?: string;
}

const TONE: Record<Signal["tone"], { text: string; disc: string }> = {
  accent: { text: "text-primary", disc: "bg-primary/12 text-primary" },
  // Amber: an overdue follow-up is something waiting on the person.
  warn: { text: "text-pending-foreground", disc: "bg-pending-surface text-pending-foreground" },
  neutral: { text: "text-foreground", disc: "bg-foreground/7 text-muted-foreground" },
};

export function signalsFor(
  block: SignalsBlockProps["block"],
  data: Record<string, unknown>,
  createdAt?: Date | string,
  now?: Date,
  timeZone?: string,
) {
  return evaluateSignalStrip(block.rules, { data, createdAt }, { now: now ?? new Date(), timeZone });
}

/**
 * "Why now" lines (spec 01 `signals` block): a follow-up due, a birthday coming up, the last contact
 * on record, gifts to buy.
 * Every icon is paired with its sentence; colour adds emphasis, never meaning on its own.
 */
export function SignalsBlock({ block, data, level, createdAt, now, timeZone }: SignalsBlockProps) {
  const signals = signalsFor(block, data, createdAt, now, timeZone);
  if (signals.length === 0) return null;
  return (
    <BlockFrame level={level} title={block.title}>
      <ul className="flex flex-wrap gap-x-9 gap-y-3">
        {signals.map((s) => (
          <li
            key={s.text}
            className={cn("flex items-start gap-2.5 font-medium text-base", TONE[s.tone].text)}
          >
            <span
              aria-hidden
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full",
                TONE[s.tone].disc,
              )}
            >
              <ViewIcon name={s.icon} className="size-4" />
            </span>
            {/* Relative to "now": may differ by a day between server and browser. */}
            {/* The disc is 2rem; padding centres the first line of text on it, so a wrapped line
                (a long follow-up on a phone) keeps its icon level with its start. */}
            <span className="py-[calc((2rem-1lh)/2)] first-letter:uppercase" suppressHydrationWarning>
              {s.text}
            </span>
          </li>
        ))}
      </ul>
    </BlockFrame>
  );
}
