import type { CardSpec } from "@core/vault/view";
import { cn } from "cn";
import { CardRenderer } from "./card-renderer.tsx";
import type { CollectionProps } from "./types.ts";

/** Cards with tall covers: narrow, so two stand beside each other on a phone. */
export const TALL_GRID = "grid-cols-[repeat(auto-fill,minmax(min(9.5rem,45%),1fr))] gap-x-4 gap-y-5";

export function CardsView({ records, config, actions, now, timeZone }: CollectionProps<CardSpec>) {
  return (
    <div
      className={
        config.cover?.tall
          ? cn("grid", TALL_GRID)
          : config.cover
            ? "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            : "grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-4"
      }
    >
      {records.map((r, i) => (
        <CardRenderer
          key={r.id}
          data={r}
          config={config}
          actions={actions}
          now={now}
          timeZone={timeZone}
          // The first row on a desktop (4 cards, 7 with tall covers) loads at once; the first card is the likely largest
          // paint. On a phone that is one card on screen and three just below it.
          eagerCover={i < (config.cover?.tall ? 7 : 4)}
          priorityCover={i === 0}
        />
      ))}
    </div>
  );
}
