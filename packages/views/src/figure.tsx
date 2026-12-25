import type { Figure } from "@core/vault/view";
import { placeInRange } from "@core/vault/view";
import { cn } from "cn";

/** There is no figure, which is not the same as nothing being said about it. */
export const None = () => (
  <span className="text-muted-foreground">
    <span aria-hidden>–</span>
    <span className="sr-only">None</span>
  </span>
);

/** Half the dot, so that at either end of the line it stays within it. */
const DOT = 5;
const at = (place: number, plus = DOT) =>
  `calc(${(place * 100).toFixed(1)}% + ${(plus - 2 * DOT * place).toFixed(1)}px)`;

/**
 * Where the figure stands: a dot on a line, hollow when it is beyond its ends, and a tick for what it is measured
 * against. The words are beside it.
 */
export function RangeLine({
  figure,
  data,
  className,
}: {
  figure: Figure;
  data: Record<string, unknown>;
  className?: string;
}) {
  const places = figure.range && placeInRange(data, figure.field, figure.range);
  if (!places) return null;
  return (
    <div aria-hidden className={cn("relative h-3", className)}>
      <span
        className="absolute top-1/2 h-1 -translate-y-1/2 rounded-sm bg-foreground/20"
        style={{ left: at(places.from, 0), right: at(1 - places.to, 0) }}
      />
      {places.mark === undefined ? null : (
        <span
          className="absolute top-0 h-3 w-0.5 -translate-x-1/2 bg-muted-foreground"
          style={{ left: at(places.mark) }}
        />
      )}
      <span
        className={cn(
          "absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground",
          places.outside ? "bg-background" : "bg-foreground",
        )}
        style={{ left: at(places.value) }}
      />
    </div>
  );
}
