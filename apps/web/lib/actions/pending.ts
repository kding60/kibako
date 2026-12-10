"use server";

import type { JsonObject } from "@core/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServices } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import {
  type ActionError,
  type ActionResult,
  badInput,
  mapResult,
  toActionError,
  USER_ACTOR,
} from "./result";
import { idSchema, jsonObjectSchema, packTypeSchema } from "./schemas";

const approveInput = z.strictObject({ id: idSchema, editedData: jsonObjectSchema.optional() });

/** Approve / Edit & approve. editedData: full data for a create, a merge patch for an update. */
export async function approvePendingAction(
  input: z.input<typeof approveInput>,
): Promise<ActionResult<{ recordId: string; revisionId: string | null }>> {
  const user = await requireUser();
  const parsed = approveInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const { id, editedData } = parsed.data;
  const result = await getServices(user).pending.approve(
    user.id,
    USER_ACTOR,
    id,
    editedData === undefined ? {} : { editedData: editedData as JsonObject },
  );
  // A failed validation also changes state (the change is marked failed), so always revalidate.
  revalidatePath("/", "layout");
  return mapResult(result, (v) => ({ recordId: v.recordId, revisionId: v.revisionId ?? null }));
}

const idInput = z.strictObject({ id: idSchema });

export async function rejectPendingAction(input: z.input<typeof idInput>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).pending.reject(user.id, parsed.data.id);
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, () => ({}));
}

const approveAllInput = z.strictObject({ packType: packTypeSchema.optional() });

export async function approveAllPendingAction(
  input: z.input<typeof approveAllInput>,
): Promise<
  ActionResult<{ approved: number; failed: { id: string; error: ActionError }[]; remaining: number }>
> {
  const user = await requireUser();
  const parsed = approveAllInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).pending.approveAll(user.id, USER_ACTOR, parsed.data.packType);
  revalidatePath("/", "layout");
  return mapResult(result, (v) => ({
    approved: v.results.filter((r) => r.result.ok).length,
    failed: v.results.flatMap((r) =>
      r.result.ok ? [] : [{ id: r.id, error: toActionError(r.result.error) }],
    ),
    remaining: v.remaining,
  }));
}
