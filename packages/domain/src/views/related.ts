// Links between records (2026-12-11). A record names the records it is connected to in its own data
// (top-level `related`, declared by every pack through `relatedSchema`), so revisions, undo, pending
// changes and the additive/destructive rule cover links like any other field. The `record_links` table
// is an index derived from that data in the same transaction (services/record-links.ts), for "Linked
// from". Pure: the shape packs store and the walker the write path uses (pack-agnostic).
import { z } from "zod";
import { isPlainObject } from "../json.ts";

/** The top-level key every pack declares for its links. */
export const RELATED_FIELD = "related";
/** Reserved for record references: no pack may use this key for anything else (pack lint). */
export const RECORD_REF_KEY = "record_id";
/** Links one record may hold: bounds the write's work and the page. */
export const MAX_RELATED = 50;
export const MAX_RELATED_NOTE = 200;

/** Lower-case canonical UUID text, as Postgres returns it. */
export const RECORD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const recordRefSchema = z.strictObject({
  record_id: z
    .string()
    .regex(RECORD_ID_PATTERN, "A record id (lower-case UUID) from search_records or get_record")
    .describe("Id of another of the user's records, from search_records or get_record. Never invent one."),
  note: z
    .string()
    .trim()
    .min(1)
    .max(MAX_RELATED_NOTE)
    .optional()
    .describe('A few words on how they are connected, e.g. "recommended it" or "her birthday dish".'),
});

/**
 * The `related` field. Every pack declares exactly this schema object (pack lint compares it by
 * reference), so the agent contract, the gate and the walker below cannot drift apart.
 */
export const relatedSchema = z
  .array(recordRefSchema)
  .max(MAX_RELATED)
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, i) => {
      if (seen.has(item.record_id)) {
        ctx.addIssue({
          code: "custom",
          path: [i, RECORD_REF_KEY],
          message: "This record is already in the list; link it once.",
          params: { people_message: "This record is already linked." },
        });
      }
      seen.add(item.record_id);
    });
  })
  .optional()
  .describe(
    "Other records this one is connected to: a recipe and the friend it came from, a book and who recommended it, an article and the person it is about. Find ids with search_records; never guess one. One direction is enough: link from the record you are writing. On update send the full list, existing links included (arrays are replaced whole).",
  );

export interface RecordRef {
  /** JSON Pointer of the field holding the reference ("/related"): the `path` of a link. */
  path: string;
  /** JSON Pointer of the id itself ("/related/2/record_id"), for gate errors. */
  pointer: string;
  recordId: string;
  note: string | null;
}

/** The record references in record data, in list order. Malformed entries are skipped (the gate reports them). */
export function collectRecordRefs(data: unknown): RecordRef[] {
  if (!isPlainObject(data)) return [];
  const list = data[RELATED_FIELD];
  if (!Array.isArray(list)) return [];
  const out: RecordRef[] = [];
  list.forEach((item, i) => {
    if (!isPlainObject(item)) return;
    const id = item[RECORD_REF_KEY];
    if (typeof id !== "string" || !RECORD_ID_PATTERN.test(id)) return;
    const note = item.note;
    out.push({
      path: `/${RELATED_FIELD}`,
      pointer: `/${RELATED_FIELD}/${i}/${RECORD_REF_KEY}`,
      recordId: id,
      note: typeof note === "string" && note.trim() !== "" ? note : null,
    });
  });
  return out;
}

/** One stored link: what the `record_links` index holds for a record. */
export interface LinkKey {
  path: string;
  toRecordId: string;
}

const keyOf = (l: LinkKey) => `${l.path}\u0000${l.toRecordId}`;

/** The distinct links of record data. */
export function linkKeysOf(data: unknown): LinkKey[] {
  const seen = new Map<string, LinkKey>();
  for (const ref of collectRecordRefs(data)) {
    const key = { path: ref.path, toRecordId: ref.recordId };
    seen.set(keyOf(key), key);
  }
  return [...seen.values()];
}

/** Links to add and remove to go from `before` to `after`. */
export function diffLinks(
  before: readonly LinkKey[],
  after: readonly LinkKey[],
): { added: LinkKey[]; removed: LinkKey[] } {
  const b = new Set(before.map(keyOf));
  const a = new Set(after.map(keyOf));
  return {
    added: after.filter((l) => !b.has(keyOf(l))),
    removed: before.filter((l) => !a.has(keyOf(l))),
  };
}
