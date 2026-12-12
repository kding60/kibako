"use server";

import { revalidatePath } from "next/cache";
import { getCoverService } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { USER_ACTOR } from "./result";
import { idSchema } from "./schemas";

export type RemoveCoverResult = { ok: true } | { ok: false; message: string; readOnly?: true };

/** "Remove cover" on a record page (2026-12-11). Thin: auth → parse → one service call. */
export async function removeCoverAction(recordId: string): Promise<RemoveCoverResult> {
  const user = await requireUser();
  const parsed = idSchema.safeParse(recordId);
  if (!parsed.success) return { ok: false, message: "This record no longer exists." };
  const result = await getCoverService(user).remove(user.id, USER_ACTOR, parsed.data);
  if (!result.ok) {
    const e = result.error;
    switch (e.code) {
      case "NOT_FOUND":
        return { ok: false, message: "This record no longer exists." };
      case "READ_ONLY_DEMO":
        return { ok: false, readOnly: true, message: e.message };
      case "FORBIDDEN":
        return { ok: false, message: e.message };
      default:
        return { ok: false, message: "The cover couldn't be removed." };
    }
  }
  // The record page and the pack's cards both show it.
  revalidatePath("/", "layout");
  return { ok: true };
}
