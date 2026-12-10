"use server";

import type { MediaError, ServiceError } from "@core/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getMediaService } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { type ActionResult, badInput, toActionError, USER_ACTOR } from "./result";
import { idSchema } from "./schemas";

const MEDIA_CODES: ReadonlySet<string> = new Set(["MEDIA_REJECTED", "QUOTA_EXCEEDED", "RATE_LIMITED"]);

function isMediaError(e: MediaError | ServiceError): e is MediaError {
  return MEDIA_CODES.has(e.code) || (e.code === "NOT_FOUND" && "id" in e && !("pendingChanges" in e));
}

const removeInput = z.strictObject({ mediaId: idSchema });

/**
 * Settings → Storage "Remove": takes the photo off the record that shows it, as a normal edit (a
 * revision you can undo); the photo is then kept for undo only and no longer counts (spec 07 §5).
 */
export async function removePhotoAction(
  input: z.input<typeof removeInput>,
): Promise<ActionResult<{ recordId: string; revisionId: string | null }>> {
  const user = await requireUser();
  const parsed = removeInput.safeParse(input);
  if (!parsed.success) return badInput(parsed.error);
  const result = await getMediaService(user).removeFromRecord(user.id, USER_ACTOR, parsed.data.mediaId);
  if (!result.ok) {
    const e = result.error;
    if (isMediaError(e)) {
      return { ok: false, error: { code: "NOT_FOUND", message: "This photo is no longer on a record." } };
    }
    if (e.code === "INVALID_STATE") {
      // Archived (MediaService.removeFromRecord): plain words, no record id.
      return { ok: false, error: { code: e.code, message: "Restore the recipe to remove its photo." } };
    }
    return { ok: false, error: toActionError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, recordId: result.value.recordId, revisionId: result.value.revisionId ?? null };
}
