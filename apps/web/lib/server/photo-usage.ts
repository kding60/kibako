import "server-only";
import { type MediaUsageDto, usageDto } from "@/lib/media/messages";
import { photoFields, type SchemaNode } from "@/lib/view-utils/schema-form";
import { getMediaService } from "./container.ts";
import type { Principal } from "./principal.ts";

/**
 * What a record form needs for its photo control (spec 07): `undefined` when the pack has no photo
 * field (no control), else the user's storage use, or `null` when it cannot be read (the control
 * still works; the media configuration error is logged and the upload will say what failed).
 */
export async function photoOptionsFor(
  user: Principal & { id: string },
  schema: SchemaNode,
): Promise<{ usage: MediaUsageDto | null } | undefined> {
  if (photoFields(schema).length === 0) return undefined;
  try {
    const r = await getMediaService(user).usage(user.id);
    return { usage: r.ok ? usageDto(r.value) : null };
  } catch (error) {
    console.error("[media] storage use unavailable:", error instanceof Error ? error.message : error);
    return { usage: null };
  }
}
