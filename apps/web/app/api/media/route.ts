import { getMediaService } from "@/lib/server/container";
import { appOrigins } from "@/lib/server/env";
import { createUploadHandler } from "@/lib/server/media-routes";
import { getSessionUser } from "@/lib/server/session";

// Photo upload (spec 07 §4.1): the dashboard's photo control sends the downscaled image as the body.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = createUploadHandler({
  getUserId: async () => (await getSessionUser())?.id ?? null,
  media: getMediaService,
  allowedOrigins: appOrigins,
});
