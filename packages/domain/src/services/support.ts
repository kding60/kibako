// Shared plumbing for the application services: dependencies, error mapping, small pure helpers.

import type { Access } from "../access/read-only.ts";
import {
  DomainError,
  IdConflictError,
  InvalidCursorError,
  ReadOnlyError,
  RecordNotFoundError,
  StaleStateError,
  UnknownPackError,
  UnsafeKeyError,
} from "../errors.ts";
import { deepEqual, escapePointerToken, isPlainObject } from "../json.ts";
import type { PackRegistry } from "../packs/registry.ts";
import type { PackDefinition } from "../packs/types.ts";
import { upcast } from "../packs/upcast.ts";
import type {
  Clock,
  IdGenerator,
  JsonObject,
  PackSetting,
  RecordEntity,
  RevisionEntity,
  TenantRepos,
  UnitOfWork,
} from "../ports.ts";
import type { GateError } from "../validation/validate-record.ts";
import {
  err,
  type Result,
  type RevertedRef,
  type RevisionSummary,
  readOnlyRefusal,
  type ServiceError,
} from "./result.ts";

export interface ServiceDeps {
  uow: UnitOfWork;
  packs: PackRegistry;
  clock: Clock;
  ids: IdGenerator;
  /** Public dashboard origin used in receipts and URLs, e.g. "https://app.example.com". */
  appUrl: string;
  /**
   * Spec 08 L3: called once per record a service inserted or updated, after its transaction committed
   * (never for a rolled-back or staged write). Must not throw or block; the web layer schedules
   * background work with it.
   */
  onRecordWritten?: (userId: string, recordId: string) => void;
  /** Receives a listener's exception (the write itself has already succeeded). */
  onListenerError?: (error: unknown) => void;
  /**
   * Spec 09: `read-only` (the public demo) makes `createServices` refuse every write with
   * READ_ONLY_DEMO at service entry and in the repositories. Default `read-write`.
   */
  access?: Access;
}

/**
 * Internal control flow: thrown inside a `forTenant` callback to abort (roll back) the transaction
 * with an expected failure. Never escapes a service method — `runService` turns it into a Result.
 */
export class ServiceAbort extends Error {
  readonly error: ServiceError;
  constructor(error: ServiceError) {
    super(`Service aborted: ${error.code}`);
    this.error = error;
  }
}

/** Abort the current transaction with an expected failure. */
export function fail(error: ServiceError): never {
  throw new ServiceAbort(error);
}

export function validationFailed(errors: GateError[], hint: string): ServiceError {
  return { code: "VALIDATION_FAILED", errors, hint };
}

/** Map domain/port errors to ServiceError at the service boundary; anything else is a bug → rethrow. */
export function toServiceError(error: unknown, packs: PackRegistry): ServiceError | undefined {
  if (error instanceof ServiceAbort) return error.error;
  if (!(error instanceof DomainError)) return undefined;
  if (error instanceof UnknownPackError) {
    return { code: "UNKNOWN_PACK", packType: error.packType, available: packs.list().map((p) => p.type) };
  }
  if (error instanceof RecordNotFoundError) return { code: "NOT_FOUND", id: error.id };
  if (error instanceof ReadOnlyError) return readOnlyRefusal();
  if (error instanceof StaleStateError) {
    return {
      code: "INVALID_STATE",
      message: `${error.entity} ${error.id} is already ${error.actual}; only ${error.expected} changes can be resolved.`,
    };
  }
  if (error instanceof IdConflictError) return { code: "CONFLICT", message: error.message };
  if (error instanceof InvalidCursorError) {
    return validationFailed(
      [{ path: "/cursor", code: "invalid_cursor", message: error.message }],
      "Drop the cursor to start from the first page.",
    );
  }
  if (error instanceof UnsafeKeyError) {
    return validationFailed(
      [{ path: error.path, code: "unsafe_key", message: `Field name "${error.key}" is not allowed.` }],
      "Remove the listed field and try again.",
    );
  }
  return undefined;
}

/** Runs a service body; maps expected domain errors to `{ ok: false }`, rethrows everything else. */
export async function runService<T>(packs: PackRegistry, fn: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await fn();
  } catch (error) {
    const mapped = toServiceError(error, packs);
    if (mapped) return err(mapped);
    throw error;
  }
}

export function requirePack(packs: PackRegistry, packType: string): PackDefinition {
  const pack = packs.get(packType);
  if (!pack) fail({ code: "UNKNOWN_PACK", packType, available: packs.list().map((p) => p.type) });
  return pack;
}

/**
 * Agents may not write to a pack the user disabled; users always may (decision, spec 03 "Deviations
 * (M3)"). Safe default: only `kind === "user"` is privileged — any other kind gets agent behaviour.
 */
export function assertAgentMayWrite(
  actor: { kind: string },
  packType: string,
  setting: PackSetting | null,
): void {
  if (actor.kind !== "user" && setting?.enabled === false) fail({ code: "PACK_DISABLED", packType });
}

/** The privileged branch everywhere: only an explicit user actor. Everything else is an agent. */
export function isUser(actor: { kind: string }): boolean {
  return actor.kind === "user";
}

/** Record title from `pack.titleField` (falls back to the id). */
export function titleOf(
  pack: PackDefinition | undefined,
  data: JsonObject | null | undefined,
  id: string,
): string {
  const value = pack && data ? data[pack.titleField] : undefined;
  return typeof value === "string" && value.trim() !== "" ? value : id;
}

/** Stored data upcast to the pack's current version (ADR-11); not validated. */
export function readData(
  pack: PackDefinition,
  record: Pick<RecordEntity, "data" | "schemaVersion">,
): JsonObject {
  return upcast(pack, record.data, record.schemaVersion).data as JsonObject;
}

/**
 * "Nothing there": `undefined`, `null`, `""` (also whitespace-only), `false`, `[]`, `{}` (or an object
 * of only empty values). Gate defaults (`tags: []`, `bookmarked: false`, …) are empty, so a create
 * does not report them as changes (E2E review: create receipts/diffs listed every defaulted key).
 */
export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.values(value).every(isEmptyValue);
  return false;
}

/**
 * Top-level keys whose values differ between two data objects. A `null` side means "no record"
 * (create, or the archived side of nothing): then only keys with a NON-EMPTY value on the other side
 * count (`isEmptyValue`), so a create lists what was actually filled in, not schema defaults.
 */
export function changedFields(previous: JsonObject | null, next: JsonObject | null): string[] {
  if (previous === null || next === null) {
    const present = previous ?? next ?? {};
    return Object.keys(present)
      .filter((k) => !isEmptyValue(present[k]))
      .sort();
  }
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  return [...keys].filter((k) => !deepEqual(previous[k], next[k])).sort();
}

export function summarizeRevision(
  r: RevisionEntity,
  reverted?: ReadonlyMap<string, RevertedRef>,
): RevisionSummary {
  const target = r.revertsRevisionId ? reverted?.get(r.revertsRevisionId) : undefined;
  return {
    id: r.id,
    operation: r.operation,
    actor: r.actor,
    actorDetail: r.actorDetail,
    changedFields: changedFields(r.previousData, r.newData),
    approvedVia: r.approvedVia,
    ...(target ? { reverted: target } : {}),
    createdAt: r.createdAt,
  };
}

/**
 * The revisions undone by the `revert` revisions in `revisions` (looked up in the list first, then
 * by id), so history/activity can say "undid the update from …" vs "redid …". Read-only.
 */
export async function revertedRefs(
  repos: TenantRepos,
  revisions: readonly RevisionEntity[],
): Promise<Map<string, RevertedRef>> {
  const byId = new Map(revisions.map((r) => [r.id, r]));
  const out = new Map<string, RevertedRef>();
  for (const r of revisions) {
    const id = r.revertsRevisionId;
    if (!id || out.has(id)) continue;
    const target = byId.get(id) ?? (await repos.revisions.findById(id));
    if (target) out.set(id, { id, operation: target.operation, createdAt: target.createdAt });
  }
  return out;
}

export interface DiffEntry {
  /** JSON Pointer into the record data. */
  path: string;
  /** `null` when absent. */
  before: unknown;
  /** `null` when absent. */
  after: unknown;
}

/**
 * Value-level diff: recurses into plain objects, reports arrays and scalars whole. Sorted by path.
 * `before === null` (a create): empty values of `after` (`isEmptyValue`: schema defaults like `[]`,
 * `false`, `""`) are skipped, so a create diff only shows filled-in fields and never a "removed" row.
 */
export function diffData(before: JsonObject | null, after: JsonObject | null): DiffEntry[] {
  const out: DiffEntry[] = [];
  const creating = before === null;
  const walk = (a: unknown, b: unknown, at: string) => {
    if (deepEqual(a, b)) return;
    if (creating && isEmptyValue(b)) return;
    if (isPlainObject(a) && isPlainObject(b)) {
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      for (const k of keys) walk(a[k], b[k], `${at}/${escapePointerToken(k)}`);
      return;
    }
    out.push({ path: at, before: a ?? null, after: b ?? null });
  };
  walk(before ?? {}, after ?? {}, "");
  return out;
}

export interface Urls {
  record(id: string): string;
  history(id: string): string;
  suggestions(pendingChangeId: string): string;
}

export function makeUrls(appUrl: string): Urls {
  const base = appUrl.replace(/\/+$/, "");
  const enc = encodeURIComponent;
  return {
    record: (id) => `${base}/records/${enc(id)}`,
    history: (id) => `${base}/records/${enc(id)}/history`,
    suggestions: (pendingChangeId) => `${base}/suggestions#${enc(pendingChangeId)}`,
  };
}

/** Pending changes that target an id with no visible record (staged creates), for NOT_FOUND details. */
export async function notFound(repos: TenantRepos, id: string): Promise<ServiceError> {
  const pending = await repos.pending.listPendingForRecord(id);
  return pending.length > 0
    ? { code: "NOT_FOUND", id, pendingChanges: pending.map((p) => ({ id: p.id, operation: p.operation })) }
    : { code: "NOT_FOUND", id };
}
