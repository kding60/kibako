// Application services (spec 03 §4). Constructed once in the composition root via createServices.

import type { Access } from "../access/read-only.ts";
import {
  COVER_READ_METHODS,
  LINK_PREVIEW_READ_METHODS,
  MEDIA_READ_METHODS,
  READ_SERVICE_METHODS,
  readOnlyService,
  readOnlyUnitOfWork,
} from "../access/read-only.ts";
import { CoverService, type CoverServiceDeps } from "./cover-service.ts";
import { HistoryService } from "./history-service.ts";
import { LinkPreviewService, type LinkPreviewServiceDeps } from "./link-preview-service.ts";
import { MediaService, type MediaServiceDeps } from "./media-service.ts";
import { PackSettingsService } from "./pack-settings-service.ts";
import { PendingService } from "./pending-service.ts";
import { notifyingUnitOfWork } from "./post-commit.ts";
import { RecordService } from "./record-service.ts";
import type { ServiceDeps } from "./support.ts";
import { UserSettingsService } from "./user-settings-service.ts";
import { ViewService } from "./view-service.ts";

export { AGENT_CONTEXT_HINT, AGENT_CONTEXT_LIMIT } from "./agent-context.ts";
export {
  CoverService,
  type CoverServiceDeps,
  type CoverSyncOutcome,
  type CoverView,
} from "./cover-service.ts";
export {
  type ActivityItem,
  HistoryService,
  MAX_NEWER_REVISIONS_LISTED,
  type RevertInput,
  type RevertResult,
  type RevisionView,
} from "./history-service.ts";
export {
  type LinkPreviewError,
  LinkPreviewService,
  type LinkPreviewServiceDeps,
  type LinkPreviewView,
  type LinkRefreshResult,
  type LinkSyncOutcome,
} from "./link-preview-service.ts";
export { assertAgentLeavesPhotos, PHOTO_AGENT_HINT } from "./media-refs.ts";
export {
  type GcResult,
  type MediaError,
  type MediaRejectReason,
  MediaService,
  type MediaServiceDeps,
  type MediaUsage,
  type OpenedMedia,
  type StoredPhoto,
  type UploadedMedia,
} from "./media-service.ts";
export {
  PackSettingsService,
  type PackSettingsUpdate,
  type PackSettingsView,
} from "./pack-settings-service.ts";
export {
  APPROVE_ALL_CAP,
  type ApproveAllResult,
  type ApproveOptions,
  CHAT_APPROVALS_DISABLED_MESSAGE,
  type PendingChangeView,
  PendingService,
  type ResolveResult,
} from "./pending-service.ts";
export { notifyingUnitOfWork, type RecordWrittenListener } from "./post-commit.ts";
export { formatReceipt, type ReceiptInput } from "./receipt.ts";
export { RELATED_HINT } from "./record-links.ts";
export {
  type AgentContext,
  type AgentContextItem,
  type ArchiveResult,
  type ConnectedRecord,
  type LinkingRecord,
  type ListInput,
  type PackListing,
  type PackSchema,
  type RecordDetail,
  RecordService,
  type RecordSummary,
  type RelatedRecord,
  type RestoreResult,
  type SearchHit,
  type SearchInput,
  type UpsertInput,
  type WriteResult,
} from "./record-service.ts";
export {
  type ApprovalError,
  err,
  ok,
  READ_ONLY_DEMO_MESSAGE,
  type ReadOnlyRefusal,
  type Result,
  type RevertedRef,
  type RevisionSummary,
  readOnlyRefusal,
  type ServiceError,
  type ServiceErrorCode,
} from "./result.ts";
export { changedFields, type DiffEntry, diffData, isEmptyValue, type ServiceDeps } from "./support.ts";
export { UserSettingsService, type UserSettingsUpdate } from "./user-settings-service.ts";
export { type ViewResult, ViewService } from "./view-service.ts";
export {
  LINK_PREVIEW_SYSTEM_ACTOR,
  MAX_ACTOR_DETAIL_LENGTH,
  persistedActorDetail,
} from "./writes.ts";

export interface Services {
  records: RecordService;
  pending: PendingService;
  history: HistoryService;
  views: ViewService;
  packSettings: PackSettingsService;
  userSettings: UserSettingsService;
}

export function createServices(input: ServiceDeps): Services {
  if (input.access === "read-only") {
    // Spec 09 D3: reads only, at service entry and in the repositories; nothing is written, so there
    // is nothing to notify.
    const deps: ServiceDeps = { ...input, uow: readOnlyUnitOfWork(input.uow), onRecordWritten: undefined };
    const r = READ_SERVICE_METHODS;
    return {
      records: readOnlyService(new RecordService(deps), r.records),
      pending: readOnlyService(new PendingService(deps), r.pending),
      history: readOnlyService(new HistoryService(deps), r.history),
      views: readOnlyService(new ViewService(deps), r.views),
      packSettings: readOnlyService(new PackSettingsService(deps), r.packSettings),
      userSettings: readOnlyService(new UserSettingsService(deps), r.userSettings),
    };
  }
  // Spec 08 L3: a post-commit hook for every service path, when the composition root asks for one.
  const deps: ServiceDeps = input.onRecordWritten
    ? { ...input, uow: notifyingUnitOfWork(input.uow, input.onRecordWritten, input.onListenerError) }
    : input;
  return {
    records: new RecordService(deps),
    pending: new PendingService(deps),
    history: new HistoryService(deps),
    views: new ViewService(deps),
    packSettings: new PackSettingsService(deps),
    userSettings: new UserSettingsService(deps),
  };
}

/** MediaService for `access` (spec 09): read-only serves and reports, and refuses every change. */
export function createMediaService(deps: MediaServiceDeps & { access?: Access }): MediaService {
  if (deps.access !== "read-only") return new MediaService(deps);
  return readOnlyService(
    new MediaService({ ...deps, uow: readOnlyUnitOfWork(deps.uow) }),
    MEDIA_READ_METHODS,
  );
}

/** LinkPreviewService for `access` (spec 09): read-only shows stored previews, never fetches. */
export function createLinkPreviewService(
  deps: LinkPreviewServiceDeps & { access?: Access },
): LinkPreviewService {
  if (deps.access !== "read-only") return new LinkPreviewService(deps);
  return readOnlyService(
    new LinkPreviewService({ ...deps, uow: readOnlyUnitOfWork(deps.uow) }),
    LINK_PREVIEW_READ_METHODS,
  );
}

/** CoverService for `access` (spec 09): read-only shows stored covers, never looks one up. */
export function createCoverService(deps: CoverServiceDeps & { access?: Access }): CoverService {
  if (deps.access !== "read-only") return new CoverService(deps);
  return readOnlyService(
    new CoverService({ ...deps, uow: readOnlyUnitOfWork(deps.uow) }),
    COVER_READ_METHODS,
  );
}
