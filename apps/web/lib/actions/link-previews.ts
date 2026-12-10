"use server";

import { revalidatePath } from "next/cache";
import { getLinkPreviewService } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { USER_ACTOR } from "./result";
import { idSchema } from "./schemas";

/** `message` is set when the attempt failed: the page keeps any earlier preview (spec 08 §6). */
export type RefreshPreviewResult =
  | { ok: true; status: "none" | "pending" | "ready" | "failed"; message?: string }
  | { ok: false; message: string; readOnly?: true };

/** Spec 08 §6: what a failed attempt says. */
const REFRESH_FAILED_MESSAGE = "That page couldn't be read just now. The link still works.";

/**
 * "Refresh preview" on a record page (spec 08 §3.2). Thin: auth → parse → one service call. The
 * fetch runs inside this action (the person is waiting for it); the service bounds it.
 */
export async function refreshLinkPreviewAction(recordId: string): Promise<RefreshPreviewResult> {
  const user = await requireUser();
  const parsed = idSchema.safeParse(recordId);
  if (!parsed.success) return { ok: false, message: "This record no longer exists." };
  const result = await getLinkPreviewService(user).refresh(user.id, USER_ACTOR, parsed.data);
  if (!result.ok) {
    const e = result.error;
    switch (e.code) {
      case "RATE_LIMITED":
        return {
          ok: false,
          message:
            e.retryAfterSeconds >= 60
              ? "Too many previews fetched just now. Try again in a minute."
              : `Try again in ${e.retryAfterSeconds} ${e.retryAfterSeconds === 1 ? "second" : "seconds"}.`,
        };
      case "NOT_FOUND":
        return { ok: false, message: "This record no longer exists." };
      case "INVALID_STATE":
      case "FORBIDDEN":
        return { ok: false, message: e.message };
      case "READ_ONLY_DEMO":
        return { ok: false, readOnly: true, message: e.message };
      default:
        return { ok: false, message: "The preview couldn't be refreshed." };
    }
  }
  revalidatePath("/", "layout");
  const { view, lastAttemptFailed } = result.value;
  return lastAttemptFailed
    ? { ok: true, status: view.status, message: REFRESH_FAILED_MESSAGE }
    : { ok: true, status: view.status };
}
