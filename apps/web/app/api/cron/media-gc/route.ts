import { listUserIds } from "@core/db";
import { getMediaService } from "@/lib/server/container";
import { getAuthDb } from "@/lib/server/db";
import { getEnv } from "@/lib/server/env";
import { createMediaGcHandler } from "@/lib/server/media-routes";

// Daily photo clean-up (spec 07 §4.6), scheduled in vercel.json; guarded by CRON_SECRET.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = createMediaGcHandler({
  cronSecret: () => getEnv().CRON_SECRET,
  // The owner connection: app_user has no access to Better Auth's user table (spec 02 C4).
  listUserIds: () => listUserIds(getAuthDb()),
  media: getMediaService,
});
