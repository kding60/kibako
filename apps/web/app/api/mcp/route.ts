import { getMcpRoute } from "@/lib/server/mcp-route";

// MCP endpoint (spec 04 §2): Streamable HTTP, stateless, OAuth bearer tokens from /api/auth.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request) => getMcpRoute().handle(request);
export const GET = (request: Request) => getMcpRoute().handle(request);
export const DELETE = (request: Request) => getMcpRoute().handle(request);
export const OPTIONS = (request: Request) => getMcpRoute().preflight(request);
