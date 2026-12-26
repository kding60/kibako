import type { Arranged, CardSpec, Look } from "@core/vault/view";
import { type CSSProperties, useId } from "react";
import { CardRenderer } from "./card-renderer.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";
import { humanize } from "./utils/format.ts";

/** As many beside each other as there is room for. The width is the collection's to set (`cardWidth`). */
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(var(--card-width,17rem),100%),1fr))] gap-4";
/** Cards with tall covers: narrow, so two stand beside each other on a phone. */
const TALL_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(var(--tall-width,min(9.5rem,45%)),1fr))] gap-x-4 gap-y-5";
export const gridOf = ({ cover }: CardSpec) => (cover?.tall ? TALL_GRID : GRID);

/** The least room a card takes in each size the person can choose. On a phone a tall small one is a third of it. */
export const cardWidth = (size: Look["size"]) =>
  (size === "small"
    ? { "--card-width": "min(12rem,45%)", "--tall-width": "min(8rem,30%)" }
    : size === "large"
      ? { "--card-width": "24rem", "--tall-width": "min(14rem,45%)" }
      : undefined) as CSSProperties | undefined;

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
    <div className={gridOf(config)}>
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
