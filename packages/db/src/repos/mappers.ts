/** Row ↔ domain entity mapping. Drizzle row types never leave @core/db. */
import type {
  ApprovedVia,
  CaptureMode,
  PackSetting,
  PendingChangeEntity,
  PendingOp,
  PendingReason,
  PendingStatus,
  RecordEntity,
  RecordStatus,
  RevisionEntity,
  RevisionOp,
} from "@core/domain";
import type { pendingChanges, recordRevisions, records, userPackSettings } from "../schema/app.ts";

type RecordRow = typeof records.$inferSelect;
type RevisionRow = typeof recordRevisions.$inferSelect;
type PendingRow = typeof pendingChanges.$inferSelect;
type PackSettingRow = typeof userPackSettings.$inferSelect;

// Narrowing casts below are safe: the columns are guarded by CHECK constraints in the schema.

export function toRecordEntity(r: RecordRow): RecordEntity {
  return {
    id: r.id,
    userId: r.userId,
    packType: r.packType,
    schemaVersion: r.schemaVersion,
    status: r.status as RecordStatus,
    data: r.data,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export function toRevisionEntity(r: RevisionRow): RevisionEntity {
  return {
    id: r.id,
    seq: r.seq,
    recordId: r.recordId,
    userId: r.userId,
    packType: r.packType,
    operation: r.operation as RevisionOp,
    schemaVersion: r.schemaVersion,
    previousData: r.previousData,
    newData: r.newData,
    previousStatus: r.previousStatus as RecordStatus | null,
    newStatus: r.newStatus as RecordStatus,
    actor: r.actor as RevisionEntity["actor"],
    actorDetail: r.actorDetail,
    revertsRevisionId: r.revertsRevisionId,
    approvedVia: r.approvedVia as ApprovedVia | null,
    createdAt: r.createdAt,
  };
}

export function toPendingEntity(r: PendingRow): PendingChangeEntity {
  return {
    id: r.id,
    userId: r.userId,
    packType: r.packType,
    recordId: r.recordId,
    operation: r.operation as PendingOp,
    payload: r.payload,
    schemaVersion: r.schemaVersion,
    reason: r.reason as PendingReason,
    actorDetail: r.actorDetail,
    status: r.status as PendingStatus,
    failure: r.failure ?? null,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
  };
}

export function toPackSetting(r: Pick<PackSettingRow, "enabled" | "captureMode">): PackSetting {
  return { enabled: r.enabled, captureMode: r.captureMode as CaptureMode | null };
}
