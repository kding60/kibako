import { getAuth } from "@/lib/server/auth";
import { discoveryPreflight, openIdConfigurationRoute } from "@/lib/server/oauth-routes";

// OpenID Provider metadata (some MCP clients probe it before RFC 8414).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => openIdConfigurationRoute(getAuth())(request);
export const OPTIONS = discoveryPreflight;
