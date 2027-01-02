// @core/views: cards, pages and their pieces, drawn from a type's ViewConfig. Knows no particular type,
// and nothing of where it is drawn beyond ViewHost.
export { Menu } from "./browse-bar.tsx";
export { buttonClass } from "./chrome/button.ts";
export { EmptyState } from "./chrome/empty-state.tsx";
export { PageHeader } from "./chrome/page-header.tsx";
export { RelativeTime } from "./chrome/relative-time.tsx";
export { CollectionView } from "./collection-view.tsx";
export { DetailPageRenderer, pageColumns } from "./detail-page-renderer.tsx";
export { ElementList } from "./elements.tsx";
export { type ColourRun, type EditorProps, type ViewHost, ViewHostContext } from "./host.ts";
export { LineIcon } from "./icons.tsx";
export { LineChange } from "./line-change.tsx";
export { LookMenu } from "./look-menu.tsx";
export { MarkedText, type PageMarks } from "./marked.tsx";
export { RecordMark } from "./record-mark.tsx";
export type { PatchFieldFn, PatchResult, ViewActions, ViewRecord } from "./types.ts";
export { calloutAt, placeInCallout } from "./utils/callout.ts";
export { coverFace } from "./utils/card.ts";
export { diff, hasUnseen } from "./utils/marks.ts";
export { placeInTable, tableAt } from "./utils/table.ts";
export type { PageWriting, WriteResult } from "./write.tsx";
