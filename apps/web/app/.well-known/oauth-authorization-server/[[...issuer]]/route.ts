import { getAuth } from "@/lib/server/auth";
import { authorizationServerMetadataRoute, discoveryPreflight } from "@/lib/server/oauth-routes";

// RFC 8414 metadata, at the root and at the issuer-path-suffixed URL (/…/api/auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => authorizationServerMetadataRoute(getAuth())(request);
export const OPTIONS = discoveryPreflight;
