import "server-only";
import { createMcpRouteHandler } from "@/lib/mcp/http";
import { type Auth, getAuth, mcpResourceUrl } from "./auth.ts";
import { getServices } from "./container.ts";
import { isReadOnlyUserId } from "./demo/service.ts";
import { getEnv } from "./env.ts";
import { principalFor } from "./principal.ts";

/** OAuth client display names by client_id (bounded; names rarely change). */
function clientNameLookup(auth: Auth): (clientId: string) => Promise<string | null> {
  const cache = new Map<string, string | null>();
  return async (clientId) => {
    if (cache.has(clientId)) return cache.get(clientId) ?? null;
    let name: string | null = null;
    try {
      const ctx = await auth.$context;
      const client = await ctx.adapter.findOne<{ name?: string | null }>({
        model: "oauthClient",
        where: [{ field: "clientId", value: clientId }],
      });
      name = client?.name ?? null;
    } catch (error) {
      console.error("[mcp] oauth client lookup failed:", error instanceof Error ? error.message : error);
      return null;
    }
    if (cache.size >= 500) cache.clear();
    cache.set(clientId, name);
    return name;
  };
}

let route: ReturnType<typeof createMcpRouteHandler> | undefined;

/** The /api/mcp handlers, wired to the app's auth, services and env on first use. */
export function getMcpRoute(): ReturnType<typeof createMcpRouteHandler> {
  if (!route) {
    const env = getEnv();
    const auth = getAuth();
    route = createMcpRouteHandler({
      auth,
      resource: mcpResourceUrl(env.APP_URL),
      // A token's user is never a session: write access is decided per user (spec 09 D13).
      services: getServices(principalFor(false)),
      readOnly: { services: getServices(principalFor(true)), isReadOnlyUser: isReadOnlyUserId },
      appUrl: env.APP_URL,
      oauthClientName: clientNameLookup(auth),
    });
  }
  return route;
}
