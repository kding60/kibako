import { getField } from "@core/domain/client";
import { cn } from "cn";
import { RatingField } from "../fields/rating.tsx";
import { formatNumber, toFiniteNumber } from "../utils/format.ts";
import { BlockFrame } from "./block-frame.tsx";

export interface StatRowBlockProps {
  /** Heading level of the block title: 3 inside a titled sidebar. */
  level?: 2 | 3;
  block: {
    title?: string;
    stats: { label: string; field: string; unit?: string; renderer?: "rating" }[];
  };
  data: Record<string, unknown>;
  /** "strip": one compact group in the detail page's strip, its title as an italic caption. */
  variant?: "strip";
}

/** A row of numbers; stats without a value are dropped, an all-empty row renders nothing. */
export function StatRowBlock({ block, data, level, variant }: StatRowBlockProps) {
  const stats = block.stats.flatMap((s) => {
    const n = toFiniteNumber(getField(data, s.field));
    return n === undefined ? [] : [{ ...s, n }];
  });
  if (stats.length === 0) return null;
  const list = (
    <dl className={cn("flex flex-wrap", variant === "strip" ? "gap-x-6 gap-y-2" : "gap-x-8 gap-y-3")}>
      {stats.map((s) => (
        <div key={s.field} className="flex flex-col-reverse">
          <dt
            className={cn(
              "text-muted-foreground text-xs",
              variant === "strip" ? "mt-1" : "mt-1.5",
              // Stars in the strip speak for themselves (their accessible name is "4 out of 5"), so
              // the caption is for screen readers and the stars sit on the line of the signals.
              variant === "strip" && s.renderer === "rating" && "sr-only",
            )}
          >
            {s.label}
          </dt>
          <dd
            className={cn(
              "tabular font-heading font-medium leading-none",
              variant === "strip" ? "text-[1.375rem]" : "text-[1.75rem]",
            )}
          >
            {s.renderer === "rating" ? (
              <RatingField value={s.n} starClassName={variant === "strip" ? "size-[1.125rem]" : "size-5"} />
            ) : (
              formatNumber(s.n)
            )}
            {s.renderer !== "rating" && s.unit ? (
              <span className="ml-0.5 font-sans text-muted-foreground text-xs">{s.unit}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
  if (variant === "strip") {
    return (
      <section aria-label={block.title} className="flex min-w-0 items-center gap-4">
        {block.title ? (
          <p aria-hidden className="max-w-[5.5rem] font-heading text-muted-foreground leading-tight italic">
            {block.title}
          </p>
        ) : null}
        {list}
      </section>
    );
  }
  return (
    <BlockFrame level={level} title={block.title}>
      {list}
    </BlockFrame>
  );
}
