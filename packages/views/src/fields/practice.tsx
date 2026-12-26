import type { PracticeField } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { cn } from "cn";
import { type KeyboardEvent, type MouseEvent, useState } from "react";
import type { PatchResult } from "../types.ts";
import { usePress } from "../use-press.ts";
import { toFiniteNumber } from "../utils/format.ts";
import { Star } from "./rating.tsx";

const SIZES = {
  row: { room: "px-0.5 py-1.5", star: "size-4" },
  strip: { room: "px-px py-1 first:pl-0", star: "size-[1.125rem]" },
  page: { room: "p-1 first:pl-0", star: "size-6" },
};

/**
 * A rating the person sets in one press: how well they know this, or how good it was. The star that is already
 * the last one takes the rating away again. One stop for the keyboard: arrows and digits change it.
 */
export function PracticeStars({
  spec,
  data,
  save,
  required = false,
  size = "row",
  className,
}: {
  spec: PracticeField;
  data: Record<string, unknown>;
  /** null: no rating. Without it the stars can't be set. */
  save?: (value: number | null) => Promise<PatchResult>;
  /** There is always a rating. */
  required?: boolean;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { max, label } = spec;
  const exact = toFiniteNumber(getField(data, spec.field)) ?? 0;
  const saved = Math.max(0, Math.min(max, Math.round(exact)));
  const [value, press] = usePress(data, saved, save && ((n: number) => save(n === 0 ? null : n)));
  const [over, setOver] = useState<number | null>(null);
  const starAt = (event: MouseEvent) =>
    Number((event.target as Element).closest?.("[data-star]")?.getAttribute("data-star") ?? 0);
  const set = (n: number) => {
    const next = Math.max(required ? 1 : 0, Math.min(max, n));
    // Half a star is drawn as a whole one, which can still be chosen.
    if (save && (next !== value || saved !== exact)) press(next);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const { key } = event;
    if (key === "ArrowRight" || key === "ArrowUp") set(value + 1);
    else if (key === "ArrowLeft" || key === "ArrowDown") set(value - 1);
    else if (key === "Home") set(0);
    else if (key === "End") set(max);
    else if (/^\d$/.test(key) && Number(key) <= max) set(Number(key));
    else return;
    event.preventDefault();
  };
  return (
    <span
      role="slider"
      tabIndex={save ? 0 : -1}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={value === 0 ? "Not rated" : `${value} out of ${max}`}
      aria-disabled={!save}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        const star = starAt(event);
        if (star > 0) set(star === value && saved === exact && !required ? 0 : star);
        setOver(null);
      }}
      onMouseMove={(event) => setOver(starAt(event) || null)}
      onMouseLeave={() => setOver(null)}
      className={cn(
        // Above the link that covers a card or a row.
        "relative z-10 inline-flex shrink-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
        save ? "cursor-pointer" : "opacity-60",
        className,
      )}
    >
      {Array.from({ length: max }, (_, i) => (
        // The room round a star is part of it, so there is no gap to miss it by.
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed positional stars
        <span key={i} data-star={i + 1} className={SIZES[size].room}>
          <Star filled={i < (over ?? value)} className={SIZES[size].star} />
        </span>
      ))}
    </span>
  );
}
