import type { CollectionSpec } from "@core/domain";
import { sortRecords } from "@/lib/view-utils/sort";
import { pickLayout, ViewRegistry } from "./registry";
import { SectionedCardsView } from "./sectioned-cards-view";
import type { ViewActions, ViewRecord } from "./types";

export interface CollectionRendererProps {
  records: readonly ViewRecord[];
  config: CollectionSpec;
  /** Requested layout (?layout=); falls back to config.default_layout when it has no spec. */
  layout?: string | null;
  pack?: { type: string; displayName: string };
  actions?: ViewActions;
  /** Keep the given order (search relevance) instead of applying config.sort. */
  preserveOrder?: boolean;
  now?: Date;
  /** The viewer's IANA zone: "today" for signals and sections. UTC when missing. */
  timeZone?: string;
  packNames?: Record<string, string>;
}

export function CollectionRenderer({
  records,
  config,
  layout,
  pack,
  actions,
  preserveOrder,
  now,
  timeZone,
  packNames,
}: CollectionRendererProps) {
  const chosen = pickLayout(config, layout);
  const ordered = preserveOrder ? records : sortRecords(records, config.sort);
  const common = { records: ordered, pack, actions, now, timeZone, packNames };
  switch (chosen) {
    case "cards": {
      // Grouped by attention, unless searching (then results keep their relevance order, flat).
      if (config.cards && config.sections && !preserveOrder) {
        return (
          <SectionedCardsView
            records={ordered}
            config={config.cards}
            sections={config.sections}
            actions={actions}
            now={now}
            timeZone={timeZone}
          />
        );
      }
      const C = ViewRegistry.resolve("cards");
      return config.cards ? <C {...common} config={config.cards} /> : null;
    }
    case "table": {
      const C = ViewRegistry.resolve("table");
      return config.table ? <C {...common} config={config.table} /> : null;
    }
    case "board": {
      const C = ViewRegistry.resolve("board");
      return config.board ? <C {...common} config={config.board} /> : null;
    }
    case "timeline": {
      const C = ViewRegistry.resolve("timeline");
      return config.timeline ? <C {...common} config={config.timeline} /> : null;
    }
    case "topics": {
      const C = ViewRegistry.resolve("topics");
      return config.topics ? <C {...common} config={config.topics} /> : null;
    }
    default:
      return null;
  }
}
