import { getAuth } from "@/lib/server/auth";
import { authApiRoutes } from "@/lib/server/oauth-routes";

// Better Auth (sign-in/up, sessions, OAuth 2.1 provider endpoints for MCP clients).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let routes: ReturnType<typeof authApiRoutes> | undefined;
const r = () => {
  routes ??= authApiRoutes(getAuth());
  return routes;
};

export const GET = (request: Request) => r().GET(request);
export const POST = (request: Request) => r().POST(request);
export const OPTIONS = (request: Request) => r().OPTIONS(request);
