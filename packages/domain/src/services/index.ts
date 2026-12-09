// Application services (spec 03 §4). Constructed once in the composition root via createServices.
import { HistoryService } from "./history-service.ts";
import { PackSettingsService } from "./pack-settings-service.ts";
import { PendingService } from "./pending-service.ts";
import { notifyingUnitOfWork } from "./post-commit.ts";
import { RecordService } from "./record-service.ts";
import type { ServiceDeps } from "./support.ts";
import { UserSettingsService } from "./user-settings-service.ts";
import { ViewService } from "./view-service.ts";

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
export {
  type ArchiveResult,
  type ListInput,
  type PackListing,
  type PackSchema,
  type RecordDetail,
  RecordService,
  type RecordSummary,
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
  type Result,
  type RevertedRef,
  type RevisionSummary,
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
