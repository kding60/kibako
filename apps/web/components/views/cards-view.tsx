import type { CardSpec } from "@core/domain";
import { CardRenderer } from "./card-renderer";
import type { CollectionProps } from "./registry";

export function CardsView({ records, config, actions, now, timeZone }: CollectionProps<CardSpec>) {
  return (
    <div
      className={
        config.cover
          ? // Cover cards (recipes, 2026-12-08): 4 columns on a desktop, from the content column's
            // width (sidebar 15rem + padding + at most 70rem): 1 on phones, 2 from sm (tablets),
            // 3 from lg (218px cards at 1024), 4 from xl (216px at 1280, 256 at 1440, 268 max).
            // cover-band's card `sizes` must follow these numbers.
            "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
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
          // The first row on a desktop (4 cards) loads at once; the first card is the likely largest
          // paint. On a phone that is one card on screen and three just below it.
          eagerCover={i < 4}
          priorityCover={i === 0}
        />
      ))}
    </div>
  );
}
