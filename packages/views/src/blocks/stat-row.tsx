import type { StripBlock } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { cn } from "cn";
import { RatingField } from "../fields/rating.tsx";
import { formatNumber, toFiniteNumber } from "../utils/format.ts";

export interface StatRowBlockProps {
  block: Pick<Extract<StripBlock, { type: "stat_row" }>, "stats">;
  data: Record<string, unknown>;
}

/** The page strip's numbers; stats without a value are dropped, an all-empty row renders nothing. */
export function StatRowBlock({ block, data }: StatRowBlockProps) {
  const stats = block.stats.flatMap((s) => {
    const n = toFiniteNumber(getField(data, s.field));
    return n === undefined ? [] : [{ ...s, n }];
  });
  if (stats.length === 0) return null;
  return (
    <section className="flex min-w-0 items-center gap-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        {stats.map((s) => (
          <div key={s.field} className="flex flex-col-reverse">
            <dt
              className={cn(
                "mt-1 text-muted-foreground text-xs",
                // Stars speak for themselves (their accessible name is "4 out of 5"), so the caption is
                // for screen readers and the stars sit on the line of the signals.
                s.renderer === "rating" && "sr-only",
              )}
            >
              {s.label}
            </dt>
            <dd className="tabular font-heading font-medium text-[1.375rem]">
              {s.renderer === "rating" ? (
                <RatingField value={s.n} starClassName="size-[1.125rem]" />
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
    </section>
  );
}
