"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServices } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { type ActionResult, badInput, mapResult, USER_ACTOR } from "./result";
import { idSchema } from "./schemas";

const revertInput = z.strictObject({
  recordId: idSchema,
  revisionId: idSchema.optional(),
  discardNewer: z.boolean().optional(),
});

/** Undo (revisionId omitted → latest) and "Revert to before this". Redo = revert the returned revision. */
export async function revertRevisionAction(input: z.input<typeof revertInput>): Promise<
  ActionResult<{
    revisionId: string | null;
    revertedRevisionId: string;
    status: "active" | "archived" | "pending";
  }>
> {
  const user = await requireUser();
  const parsed = revertInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getServices(user).history.revert(user.id, USER_ACTOR, parsed.data);
  if (result.ok) revalidatePath("/", "layout");
  return mapResult(result, (v) => ({
    revisionId: v.revisionId ?? null,
    revertedRevisionId: v.revertedRevisionId,
    status: v.status,
  }));
}
