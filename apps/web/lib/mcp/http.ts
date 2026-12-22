// HTTP face of the MCP server (spec 04 §2): Streamable HTTP, stateless, behind Better Auth.
//
//  request ──requireMcpAuth (JWT via in-process JWKS; 401 + RFC 9728 WWW-Authenticate if missing/invalid)
//          ──createMcpHandler (fresh McpServer per request; 2026-07-28 and 2025-era clients)
//          ──registerTools (services as the token's `sub`)
//
// Built from injected dependencies so route tests run it without Next or env vars.
import { requireMcpAuth } from "@better-auth/mcp";
import type { Services } from "@core/domain";
import { type AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import { corsPreflight, withCors } from "../server/cors.ts";
import { createMcpServer } from "./server.ts";
import { loadChatApprovalsAllowed, loadPinnedContext, type ResolvedUser } from "./tools.ts";

type RequireMcpAuthAuth = Parameters<typeof requireMcpAuth>[0];

export interface McpRouteDeps {
  auth: RequireMcpAuthAuth;
  /** Canonical protected-resource URL, `${APP_URL}/api/mcp` (the tokens' audience). */
  resource: string;
  services: McpServices;
  /**
   * Spec 09 D13: the services for a token whose user is read-only (the public demo's account while
   * the demo is on), and how to tell. Both or neither; without them every user gets `services`.
   */
  readOnly?: { services: McpServices; isReadOnlyUser: (userId: string) => Promise<boolean> };
  appUrl: string;
  /** OAuth client display name for an access token's `azp` (actor fallback). */
  oauthClientName?: (clientId: string) => Promise<string | null>;
  logError?: (message: string, error: unknown) => void;
}

export type RouteHandler = (request: Request) => Promise<Response>;

type McpServices = Pick<Services, "records" | "history" | "pending" | "views" | "userSettings">;

/** Methods MCP clients use on the endpoint; GET/DELETE get the SDK's 405 in stateless mode. */
export const MCP_CORS_METHODS = "GET, POST, DELETE, OPTIONS";

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const [, token = ""] = header.match(/^\s*(?:Bearer|DPoP)\s+(\S+)/i) ?? [];
  return token;
}

/** The verified user behind an AuthInfo built by `createMcpRouteHandler`. */
function userIdOf(authInfo: AuthInfo | undefined): string {
  const userId = authInfo?.extra?.userId;
  if (typeof userId !== "string" || userId === "") throw new Error("MCP request without a verified user");
  return userId;
}

export function createMcpRouteHandler(deps: McpRouteDeps): { handle: RouteHandler; preflight: RouteHandler } {
  const logError = deps.logError ?? ((message, error) => console.error(message, error));

  const mcp = createMcpHandler(
    ({ authInfo }) => {
      const userId = userIdOf(authInfo);
      const clientId = authInfo?.clientId ?? "";
      const readOnly = authInfo?.extra?.readOnly === true;
      return createMcpServer({
        services: readOnly && deps.readOnly ? deps.readOnly.services : deps.services,
        appUrl: deps.appUrl,
        chatApprovalsAllowed: authInfo?.extra?.chatApprovalsAllowed === true,
        pinnedContext:
          typeof authInfo?.extra?.pinnedContext === "string" ? authInfo.extra.pinnedContext : null,
        logError,
        resolveUser: async (): Promise<ResolvedUser> => ({
          userId,
          oauthClientName: clientId && deps.oauthClientName ? await deps.oauthClientName(clientId) : null,
        }),
      });
    },
    {
      // Serve 2025-era clients too (per-request, no sessions): many MCP clients still speak it.
      legacy: "stateless",
      onerror: (error) => logError("[mcp] request rejected", error.message),
    },
  );

  const authed = requireMcpAuth(
    deps.auth,
    async (request, claims) => {
      if (typeof claims.sub !== "string" || claims.sub === "") {
        return new Response(JSON.stringify({ error: "invalid_token" }), { status: 401 });
      }
      // Loaded per request, after auth (the factory above is synchronous): the first gates
      // resolve_pending, the second goes into the server instructions.
      const [readOnly, chatApprovalsAllowed, pinnedContext] = await Promise.all([
        deps.readOnly?.isReadOnlyUser(claims.sub),
        loadChatApprovalsAllowed(deps.services, claims.sub),
        loadPinnedContext(deps.services, claims.sub),
      ]);
      const authInfo: AuthInfo = {
        token: bearerToken(request),
        clientId: typeof claims.azp === "string" ? claims.azp : "",
        scopes: typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [],
        ...(typeof claims.exp === "number" ? { expiresAt: claims.exp } : {}),
        resource: new URL(deps.resource),
        extra: { userId: claims.sub, readOnly: readOnly === true, chatApprovalsAllowed, pinnedContext },
      };
      return mcp.fetch(request, { authInfo });
    },
    { resource: deps.resource },
  );

  return {
    handle: async (request) => {
      try {
        return withCors(await authed(request));
      } catch (error) {
        logError("[mcp] unhandled error", error);
        return withCors(
          Response.json(
            { jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null },
            { status: 500 },
          ),
        );
      }
    },
    preflight: async (request) => corsPreflight(request, MCP_CORS_METHODS),
  };
}
