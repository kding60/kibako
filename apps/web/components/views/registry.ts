// ViewRegistry: layout name → collection component (keyed slot, spec 05 §3).
import type { BoardSpec, CardSpec, CollectionSpec, TableSpec, TimelineSpec, TopicsSpec } from "@core/domain";
import type { ComponentType } from "react";
import { BoardView } from "./board-view";
import { CardsView } from "./cards-view";
import { TableView } from "./table-view";
import { TimelineView } from "./timeline-view";
import { TopicsView } from "./topics-view";
import type { ViewActions, ViewRecord } from "./types";

export type Layout = CollectionSpec["default_layout"];
export const LAYOUTS: readonly Layout[] = ["cards", "topics", "table", "board", "timeline"];

export interface CollectionProps<C> {
  records: readonly ViewRecord[];
  config: C;
  pack?: { type: string; displayName: string };
  actions?: ViewActions;
  now?: Date;
  /** The viewer's IANA zone: "today" for signals. UTC when missing. */
  timeZone?: string;
  /** Pack display names by type, in the sidebar's order: the headings topics are listed under. */
  packNames?: Record<string, string>;
}

interface LayoutSpecs {
  cards: CardSpec;
  table: TableSpec;
  board: BoardSpec;
  timeline: TimelineSpec;
  topics: TopicsSpec;
}

const registry: { [L in Layout]: ComponentType<CollectionProps<LayoutSpecs[L]>> } = {
  cards: CardsView,
  table: TableView,
  board: BoardView,
  timeline: TimelineView,
  topics: TopicsView,
};

export const ViewRegistry = {
  resolve<L extends Layout>(layout: L): ComponentType<CollectionProps<LayoutSpecs[L]>> {
    return registry[layout];
  },
};

/** Layouts the collection config has a spec for (what the layout switcher offers). */
export function availableLayouts(config: CollectionSpec): Layout[] {
  return LAYOUTS.filter((l) => config[l] !== undefined);
}

export function isLayout(value: unknown): value is Layout {
  return typeof value === "string" && (LAYOUTS as readonly string[]).includes(value);
}

/** The user's choice when it has a spec, else default_layout. */
export function pickLayout(config: CollectionSpec, requested?: string | null): Layout {
  if (isLayout(requested) && config[requested] !== undefined) return requested;
  return config.default_layout;
}
