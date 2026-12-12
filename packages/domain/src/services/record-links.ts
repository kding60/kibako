// Links between records inside the write path (2026-12-11). Record data is the source of truth (the
// `related` field, views/related.ts); the `record_links` index is rebuilt from it in the same
// transaction by `syncRecordLinks`, which createRecord / replaceData (writes.ts) call on every data
// change. Comparing against the stored index (not the previous data) makes every write self-healing.
import { RecordNotFoundError } from "../errors.ts";
import type { JsonObject, TenantRepos } from "../ports.ts";
import type { GateError } from "../validation/validate-record.ts";
import { collectRecordRefs, diffLinks, linkKeysOf } from "../views/related.ts";
import { fail, validationFailed } from "./support.ts";

export const RELATED_HINT =
  "Link only records that exist: take ids from search_records or get_record. A record still waiting in Suggestions can be linked once the user approves it.";

const selfLink = (pointer: string): GateError => ({
  path: pointer,
  code: "self_link",
  message: "A record cannot be linked to itself.",
});

/**
 * The checks a person or agent's own write gets (create, update, inline edit), before it is saved or
 * staged: each NEWLY linked record must be this tenant's, active, and not the record itself. Links the
 * record already had are left alone, so archiving a linked record never blocks editing the other one.
 * `recordId` null = a create whose id is not allocated yet. One query, only when links were added.
 */
export async function assertRelatedTargets(
  repos: TenantRepos,
  recordId: string | null,
  previous: JsonObject | null,
  next: JsonObject,
): Promise<void> {
  const had = new Set(collectRecordRefs(previous).map((r) => r.recordId));
  const added = collectRecordRefs(next).filter((r) => !had.has(r.recordId));
  if (added.length === 0) return;
  const found = new Map(
    (await repos.records.findByIds(added.map((r) => r.recordId))).map((r) => [r.id, r] as const),
  );
  const errors: GateError[] = [];
  for (const ref of added) {
    const target = found.get(ref.recordId);
    if (ref.recordId === recordId) errors.push(selfLink(ref.pointer));
    else if (!target) {
      errors.push({
        path: ref.pointer,
        code: "unknown_record",
        message: "There is no record with this id.",
      });
    } else if (target.status !== "active") {
      errors.push({
        path: ref.pointer,
        code: "archived_record",
        message: "This record is archived; restore it before linking to it.",
      });
    }
  }
  if (errors.length > 0) fail(validationFailed(errors, RELATED_HINT));
}

/**
 * Make the `record_links` rows of `recordId` match `next` (create: `isNew`, nothing stored yet).
 * Restoring an older state (revert, approval) may link a record archived since: that is kept, the page
 * shows it muted. A target that does not exist (only possible for a forged or stale write) aborts with
 * VALIDATION_FAILED; on Postgres the foreign key is what catches it.
 */
export async function syncRecordLinks(
  repos: TenantRepos,
  recordId: string,
  next: JsonObject,
  at: Date,
  isNew = false,
): Promise<void> {
  const wanted = linkKeysOf(next);
  const self = collectRecordRefs(next).find((r) => r.recordId === recordId);
  if (self) fail(validationFailed([selfLink(self.pointer)], RELATED_HINT));
  const stored = isNew
    ? []
    : (await repos.links.listFrom(recordId)).map((l) => ({ path: l.path, toRecordId: l.toRecordId }));
  const { added, removed } = diffLinks(stored, wanted);
  if (removed.length > 0) await repos.links.remove(recordId, removed);
  if (added.length === 0) return;
  try {
    await repos.links.add(recordId, added, at);
  } catch (error) {
    if (!(error instanceof RecordNotFoundError)) throw error;
    fail(
      validationFailed(
        [{ path: "/related", code: "unknown_record", message: "A linked record does not exist." }],
        RELATED_HINT,
      ),
    );
  }
}
