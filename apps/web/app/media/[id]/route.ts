import { getMediaService } from "@/lib/server/container";
import { createServeHandler } from "@/lib/server/media-routes";
import { getSessionUser } from "@/lib/server/session";

// Serves an uploaded photo to its owner (spec 07 §4.3): `/media/<id>?size=s|m|l`.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const serve = createServeHandler({
  getUserId: async () => (await getSessionUser())?.id ?? null,
  media: getMediaService,
});

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return serve(request, (await ctx.params).id);
}
