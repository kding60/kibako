"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServices } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { type ActionResult, badInput, mapResult } from "./result";
import { captureModeSchema, packTypeSchema } from "./schemas";

const updateInput = z.strictObject({
  packType: packTypeSchema,
  enabled: z.boolean().optional(),
  /** null = follow the pack default. */
  captureMode: captureModeSchema.nullable().optional(),
});

export async function updatePackSettingsAction(
  input: z.input<typeof updateInput>,
): Promise<ActionResult<{ enabled: boolean; captureMode: "auto" | "suggest" | "explicit" }>> {
  const user = await requireUser();
  const parsed = updateInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const { packType, ...update } = parsed.data;
  const result = await getServices(user).packSettings.update(user.id, packType, update);
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({ enabled: v.enabled, captureMode: v.captureMode }));
}

const userSettingsInput = z.strictObject({
  allowChatApprovals: z.boolean(),
});

/** Settings → "Allow approving suggestions from chat" (opt-in for the MCP Apps card's resolve_pending). */
export async function updateUserSettingsAction(
  input: z.input<typeof userSettingsInput>,
): Promise<ActionResult<{ allowChatApprovals: boolean }>> {
  const user = await requireUser();
  const parsed = userSettingsInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).userSettings.update(user.id, parsed.data);
  if (result.ok) revalidatePath("/settings");
  return mapResult(result, (v) => ({ allowChatApprovals: v.allowChatApprovals }));
}
