// Zero-dependency pure helpers safe for browser / `"use client"` components (never pulls `zod`).
export { MAX_UPLOAD_BYTES, MEDIA_SIZES, MEDIA_WIDTHS } from "./media/limits.ts";
export { coverIcon, coverPhoto } from "./views/cover.ts";
export { getField } from "./views/get-field.ts";
export {
  LEGACY_PHOTO_SRC_PATTERN,
  MEDIA_SRC_PATTERN,
  mediaIdOf,
  PHOTO_SRC_PATTERN,
  type PhotoCredit,
  type PhotoValue,
  readPhoto,
  readRenderablePhoto,
} from "./views/photo-read.ts";
export { RELATED_FIELD } from "./views/related-field.ts";
export {
  collectHighlights,
  dayPhrase,
  evaluateSignalStrip,
  evaluateSignals,
  groupBySignals,
  type Highlight,
  relativeDays,
  type SectionGroup,
  type Signal,
  type SignalClock,
  type SignalRecord,
  todayNumber,
} from "./views/signals.ts";
