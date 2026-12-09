import { getAuth } from "@/lib/server/auth";
import { discoveryPreflight, protectedResourceMetadataRoute } from "@/lib/server/oauth-routes";

// RFC 9728 protected-resource metadata for /api/mcp (root and /api/mcp-suffixed URL).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => protectedResourceMetadataRoute(getAuth())(request);
export const OPTIONS = discoveryPreflight;
