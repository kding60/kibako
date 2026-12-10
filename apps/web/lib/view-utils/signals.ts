// Signal rules → the "why this matters now" lines. The evaluation is pure domain logic
// (`@core/domain` views/signals.ts, 2026-12-07), so the server, the cards and any future digest agree;
// this module re-exports it for the dashboard. "Today" is the viewer's calendar day (`tz` cookie),
// UTC when it is not known yet.
export {
  collectHighlights,
  evaluateSignalStrip,
  evaluateSignals,
  groupBySignals,
  type Highlight,
  relativeDays,
  type SectionGroup,
  type Signal,
  type SignalClock,
  type SignalRecord,
} from "@core/domain/client";
