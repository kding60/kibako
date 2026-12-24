// @core/views: cards, pages and their pieces, drawn from a type's ViewConfig. Knows no particular type,
// and nothing of where it is drawn beyond ViewHost.
export { CardsView } from "./cards-view.tsx";
export { BrandMark } from "./chrome/brand-mark.tsx";
export { buttonClass } from "./chrome/button.ts";
export { EmptyState } from "./chrome/empty-state.tsx";
export { PageHeader } from "./chrome/page-header.tsx";
export { RelativeTime } from "./chrome/relative-time.tsx";
export { DetailPageRenderer } from "./detail-page-renderer.tsx";
export { type ViewHost, ViewHostContext } from "./host.ts";
export { LineIcon } from "./icons.tsx";
export { RecordMark } from "./record-mark.tsx";
export { SectionedCardsView } from "./sectioned-cards-view.tsx";
export type { PatchFieldFn, PatchResult, ViewActions, ViewRecord } from "./types.ts";
export { coverFace } from "./utils/card.ts";
export { SAFE_LINK_REL, safeHref } from "./utils/links.ts";
