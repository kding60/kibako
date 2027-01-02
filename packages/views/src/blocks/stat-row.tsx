import type { Figure, StripBlock } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { cn } from "cn";
import { Editable } from "../fields/edit.tsx";
import { RatingField } from "../fields/rating.tsx";
import { None, RangeLine } from "../figure.tsx";
import { noteText } from "../utils/figure.ts";
import { formatNumber, toFiniteNumber, unitText } from "../utils/format.ts";

export interface StatRowBlockProps {
  block: Pick<Extract<StripBlock, { type: "stat_row" }>, "stats">;
  data: Record<string, unknown>;
}

/** Whether any of them says where it stands, and so needs a column of its own. */
export const areExplained = (stats: readonly Figure[]) => stats.some((s) => s.range || s.note);

/** What a figure has to show: its number, or at least what it would be measured against. */
export function statsOf(stats: readonly Figure[], data: Record<string, unknown>) {
  return stats.flatMap((figure) => {
    const n = toFiniteNumber(getField(data, figure.field));
    const note = noteText(data, figure.note);
    return n === undefined && note === undefined ? [] : [{ figure, n, note }];
  });
}

/** The page strip's numbers; stats without a value are dropped, an all-empty row renders nothing. */
export function StatRowBlock({ block, data }: StatRowBlockProps) {
  const stats = statsOf(block.stats, data);
  if (stats.length === 0) return null;
  const explained = areExplained(block.stats);
  return (
    <section className={cn("min-w-0", !explained && "flex items-center gap-4")}>
      <dl
        className={
          !explained
            ? "flex flex-wrap gap-x-6 gap-y-4"
            : stats.length > 4
              ? // Two full rows, not one and a bit.
                "grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3"
              : "grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-x-8 gap-y-6"
        }
      >
        {stats.map(({ figure: s, n, note }) => (
          <div key={s.field} className={cn("flex", explained ? "min-w-0 flex-col" : "flex-col-reverse")}>
            <dt
              className={cn(
                "text-muted-foreground text-xs",
                explained ? "mb-0.5" : "mt-1",
                // Stars speak for themselves (their accessible name is "4 out of 5"), so the caption is
                // for screen readers and the stars sit on the line of the signals.
                s.renderer === "rating" && "sr-only",
              )}
            >
              {s.label}
              {s.hint ? `, ${s.hint}` : null}
            </dt>
            <dd className="tabular font-heading font-medium text-[1.375rem]">
              {s.renderer === "rating" ? (
                <Editable field={s.field}>
                  {(now) => (
                    <RatingField
                      value={toFiniteNumber(now) ?? n}
                      display={s}
                      starClassName="size-[1.125rem]"
                    />
                  )}
                </Editable>
              ) : null}
              {s.renderer !== "rating" && n !== undefined ? (
                <Editable field={s.field}>
                  {(now) => (
                    <>
                      {formatNumber(toFiniteNumber(now) ?? n, s.decimals)}
                      {s.unit ? (
                        <span className="font-sans text-muted-foreground text-xs">{unitText(s.unit)}</span>
                      ) : null}
                    </>
                  )}
                </Editable>
              ) : null}
              {n === undefined ? <None /> : null}
            </dd>
            {explained ? (
              <dd className="min-w-0">
                <RangeLine figure={s} data={data} className="mt-1 mb-1.5" />
                {note ? (
                  <p className="tabular text-muted-foreground text-xs first-letter:uppercase">{note}</p>
                ) : null}
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    </section>
  );
}
