"use server";

import type { JsonObject } from "@core/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServices } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { type ActionResult, badInput, mapResult, USER_ACTOR } from "./result";
import { fieldRefSchema, idSchema, jsonObjectSchema, packTypeSchema } from "./schemas";

// Thin adapters: auth → parse → one service call → map Result → revalidate. No business rules here.

const createInput = z.strictObject({
  packType: packTypeSchema,
  data: jsonObjectSchema,
  allowDuplicate: z.boolean().optional(),
});

export async function createRecordAction(
  input: z.input<typeof createInput>,
): Promise<ActionResult<{ recordId: string; status: "active" | "pending" }>> {
  const user = await requireUser();
  const parsed = createInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).records.upsert(user.id, USER_ACTOR, {
    packType: parsed.data.packType,
    data: parsed.data.data as JsonObject,
    allowDuplicate: parsed.data.allowDuplicate,
  });
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({ recordId: v.recordId, status: v.status }));
}

const updateInput = z.strictObject({ packType: packTypeSchema, id: idSchema, patch: jsonObjectSchema });

/** Inline edit: `patch` is an RFC 7386 merge patch of top-level fields. */
export async function updateRecordAction(
  input: z.input<typeof updateInput>,
): Promise<ActionResult<{ recordId: string; revisionId: string | null; changedFields: string[] }>> {
  const user = await requireUser();
  const parsed = updateInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).records.upsert(user.id, USER_ACTOR, {
    packType: parsed.data.packType,
    id: parsed.data.id,
    data: parsed.data.patch as JsonObject,
  });
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({
    recordId: v.recordId,
    revisionId: v.revisionId ?? null,
    changedFields: v.changedFields,
  }));
}

const patchInput = z.tuple([
  idSchema,
  fieldRefSchema,
  z.unknown().refine((v) => v !== undefined, "value is required"),
]);

/** Positional so pages can `.bind(null, recordId)` it for detail blocks (checklist toggles). */
export async function patchFieldAction(
  recordId: string,
  fieldRef: string,
  value: unknown,
): Promise<ActionResult<{ revisionId: string | null }>> {
  const user = await requireUser();
  const parsed = patchInput.safeParse([recordId, fieldRef, value]);
  if (!parsed.success) return badInput(parsed.error);
  const [id, ref, val] = parsed.data;
  const result = await getServices(user).records.patchField(user.id, USER_ACTOR, id, ref, val);
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({ revisionId: v.revisionId ?? null }));
}

const idInput = z.strictObject({ id: idSchema });

export async function archiveRecordAction(
  input: z.input<typeof idInput>,
): Promise<ActionResult<{ revisionId: string | null }>> {
  const user = await requireUser();
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).records.archive(user.id, USER_ACTOR, parsed.data.id);
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({ revisionId: v.revisionId ?? null }));
}

export async function restoreRecordAction(
  input: z.input<typeof idInput>,
): Promise<ActionResult<{ revisionId: string }>> {
  const user = await requireUser();
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).records.restore(user.id, USER_ACTOR, parsed.data.id);
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({ revisionId: v.revisionId }));
}

const linkSearchInput = z.strictObject({ query: z.string().trim().max(200), excludeId: idSchema });

export interface LinkCandidate {
  id: string;
  packType: string;
  title: string;
}

/** "Link a record" picker: active records of any pack matching the words, the current one left out. */
export async function findLinkCandidatesAction(
  input: z.input<typeof linkSearchInput>,
): Promise<ActionResult<{ records: LinkCandidate[] }>> {
  const user = await requireUser();
  const parsed = linkSearchInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).records.search(user.id, { query: parsed.data.query, limit: 9 });
  return mapResult(result, (v) => ({
    records: v.records
      .filter((r) => r.id !== parsed.data.excludeId)
      .slice(0, 8)
      .map((r) => ({ id: r.id, packType: r.packType, title: r.title })),
  }));
}
