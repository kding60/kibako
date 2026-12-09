// Media bookkeeping inside the record write path (spec 07 §4.2–4.4). Every data change of a record
// goes through createRecord / replaceData (writes.ts), which call `syncMediaRefs` in the same
// transaction, so a record can only reference this tenant's ready uploads and the media table always
// knows which photos are in use and which are held for undo.
import { isPlainObject } from "../json.ts";
import type { JsonObject, TenantRepos } from "../ports.ts";
import type { GateError } from "../validation/validate-record.ts";
import { collectPhotos, LEGACY_PHOTO_SRC_PATTERN, mediaIdsIn, photoChanges } from "../views/photo.ts";
import { fail, validationFailed } from "./support.ts";

export const PHOTO_AGENT_HINT =
  "Leave photo out of the write: only the user can add, change or remove photos, in the dashboard. An update without it keeps the photo.";

/**
 * Agents may not add, change or remove a photo (spec 07 D5). Aborts with VALIDATION_FAILED
 * (`photo_dashboard_managed`) at each changed photo's pointer. `previous` null = a create.
 */
export function assertAgentLeavesPhotos(previous: JsonObject | null, next: JsonObject): void {
  const changed = photoChanges(previous, next);
  if (changed.length === 0) return;
  fail(
    validationFailed(
      changed.map((pointer) => ({
        path: pointer,
        code: "photo_dashboard_managed",
        message: "Photos are added in the dashboard only; leave this field out of the write.",
      })),
      PHOTO_AGENT_HINT,
    ),
  );
}

/**
 * Check and record the media references of a data change of `recordId` (create: `previous` null).
 * Newly referenced media must be this tenant's, `ready`, and unattached or already this record's;
 * a newly introduced legacy bundled path is refused. Added → attach (atomically conditional),
 * removed → detach (held for undo). Aborts the transaction with VALIDATION_FAILED on a bad reference.
 */
export async function syncMediaRefs(
  repos: TenantRepos,
  recordId: string,
  previous: JsonObject | null,
  next: JsonObject,
  at: Date,
): Promise<void> {
  const before = mediaIdsIn(previous);
  const legacyBefore = new Set(
    collectPhotos(previous)
      .filter((p) => !p.mediaId)
      .map((p) => p.photo.src),
  );
  const nextPhotos = collectPhotos(next);
  const errors: GateError[] = [];
  const added = new Set<string>();
  for (const p of nextPhotos) {
    if (!p.mediaId) {
      if (LEGACY_PHOTO_SRC_PATTERN.test(p.photo.src) && !legacyBefore.has(p.photo.src)) {
        errors.push({
          path: `${p.pointer}/src`,
          code: "legacy_photo",
          message: "Bundled demo photos can no longer be added. Upload the photo instead.",
        });
      }
      continue;
    }
    if (before.has(p.mediaId) || added.has(p.mediaId)) continue;
    // One conditional UPDATE (only a `ready` row, unattached or already this record's): a concurrent
    // GC that marked it `deleting`, or a save attaching it to another record, makes it fail here.
    // Attaching before the remaining checks is fine: a failure below rolls the transaction back.
    if (!(await repos.media.attach(p.mediaId, recordId, at))) {
      errors.push({
        path: `${p.pointer}/src`,
        code: "unknown_media",
        message: "This photo is no longer available. Upload it again.",
      });
      continue;
    }
    added.add(p.mediaId);
  }
  if (errors.length > 0) {
    fail(validationFailed(errors, "Upload the photo again, or remove it, and save."));
  }
  const after = mediaIdsIn(next);
  for (const id of before) if (!after.has(id)) await repos.media.detach(id, at);
}

/**
 * Restoring an earlier state (revert): photos whose media is gone (deleted by GC after the hold, or
 * never ready) are dropped from the data, so the record comes back without them instead of failing.
 */
export async function dropMissingMedia(repos: TenantRepos, data: JsonObject): Promise<JsonObject> {
  let out = data;
  for (const p of collectPhotos(data)) {
    if (!p.mediaId) continue;
    const row = await repos.media.findById(p.mediaId);
    if (row && row.status === "ready") continue;
    out = withoutPath(out, p.segments);
  }
  return out;
}

function withoutPath(data: JsonObject, segments: readonly string[]): JsonObject {
  const [head, ...rest] = segments;
  if (head === undefined || !Object.hasOwn(data, head)) return data;
  const copy: JsonObject = { ...data };
  if (rest.length === 0) {
    delete copy[head];
    return copy;
  }
  const child = copy[head];
  if (!isPlainObject(child)) return data;
  copy[head] = withoutPath(child, rest);
  return copy;
}
