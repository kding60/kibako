import { getMediaService } from "@/lib/server/container";
import { appOrigins } from "@/lib/server/env";
import { createDiscardHandler } from "@/lib/server/media-routes";
import { getSessionUser } from "@/lib/server/session";

// Discard an upload never saved to a record (spec 07 §4.6): called by the photo control, best effort.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const discard = createDiscardHandler({
  getUserId: async () => (await getSessionUser())?.id ?? null,
  media: getMediaService,
  allowedOrigins: appOrigins,
});

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return discard(request, (await ctx.params).id);
}
