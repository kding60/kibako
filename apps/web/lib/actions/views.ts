"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServices } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { type ActionResult, badInput, mapResult } from "./result";
import { jsonObjectSchema, packTypeSchema } from "./schemas";

// The override itself is validated by ViewService (viewOverrideSchema + lint); here only its envelope.
const saveInput = z.strictObject({ packType: packTypeSchema, override: jsonObjectSchema });

export async function saveViewOverrideAction(input: z.input<typeof saveInput>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).views.saveOverride(
    user.id,
    parsed.data.packType,
    parsed.data.override,
  );
  if (result.ok) revalidatePath(`/packs/${parsed.data.packType}`);
  return mapResult(result, () => ({}));
}

const resetInput = z.strictObject({ packType: packTypeSchema });

export async function resetViewOverrideAction(input: z.input<typeof resetInput>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = resetInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).views.resetOverride(user.id, parsed.data.packType);
  if (result.ok) revalidatePath(`/packs/${parsed.data.packType}`);
  return mapResult(result, () => ({}));
}
