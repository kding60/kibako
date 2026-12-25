import type { Arranged, CardSpec } from "@core/vault/view";
import { cn } from "cn";
import { useId } from "react";
import { CardRenderer } from "./card-renderer.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";
import { humanize } from "./utils/format.ts";

/** Cards with tall covers: narrow, so two stand beside each other on a phone. */
export const TALL_GRID = "grid-cols-[repeat(auto-fill,minmax(min(9.5rem,45%),1fr))] gap-x-4 gap-y-5";

export function CardsView({
  records,
  groups,
  nameless = "Others",
  config,
  ...shared
}: CollectionProps<CardSpec> & {
  /** The records under headings, when they are in the order of something they share. */
  groups?: Arranged<ViewRecord>[];
  /** The heading over those that have no value for it. */
  nameless?: string;
}) {
  const id = useId();
  if (!groups) return <Grid {...shared} records={records} config={config} first />;
  return (
    <div className="flex flex-col gap-10">
      {groups.map(({ heading, records: under }, i) => (
        <section key={heading ?? ""} aria-labelledby={`${id}-${i}`} className="min-w-0">
          <h2 id={`${id}-${i}`} className="t-section mb-3.5 flex items-baseline gap-2.5">
            <span className="inline-block first-letter:uppercase">
              {heading === null ? nameless : humanize(heading)}
            </span>
            <span className="tabular font-normal font-sans text-muted-foreground text-sm">
              {under.length}
            </span>
          </h2>
          <Grid {...shared} records={under} config={config} first={i === 0} titleAs="h3" />
        </section>
      ))}
    </div>
  );
}

function Grid({
  records,
  config,
  first,
  ...shared
}: CollectionProps<CardSpec> & {
  /** Its first row is on the screen when the page opens. */
  first: boolean;
  titleAs?: "h3";
}) {
  return (
    <div
      className={cn(
        "grid",
        config.cover?.tall
          ? TALL_GRID
          : config.cover
            ? "grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            : "grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-4",
      )}
    >
      {records.map((r, i) => (
        <CardRenderer
          key={r.id}
          data={r}
          config={config}
          {...shared}
          // The first row on a desktop (4 cards, 7 with tall covers) loads at once; the first card is the
          // likely largest paint. On a phone that is one card on screen and three just below it.
          eagerCover={first && i < (config.cover?.tall ? 7 : 4)}
          priorityCover={first && i === 0}
        />
      ))}
    </div>
  );
}
