// Route-handler bodies for Better Auth + OAuth discovery (spec 04 §1). Pure functions of an auth
// instance so route tests can run them without Next or env vars; the files under app/ only bind them
// to `getAuth()`.
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { toNextJsHandler } from "better-auth/next-js";
import type { Auth } from "./auth.ts";
import { corsPreflight, withCors } from "./cors.ts";

export type RouteHandler = (request: Request) => Promise<Response>;

const DISCOVERY_METHODS = "GET, HEAD, OPTIONS";

/** `/.well-known/oauth-authorization-server[/<issuer path>]` (RFC 8414). */
export function authorizationServerMetadataRoute(auth: Auth): RouteHandler {
  const metadata = oauthProviderAuthServerMetadata(auth);
  return async (request) => withCors(await metadata(request));
}

/** `/.well-known/openid-configuration[/<issuer path>]` (some MCP clients probe it first). */
export function openIdConfigurationRoute(auth: Auth): RouteHandler {
  const metadata = oauthProviderOpenIdConfigMetadata(auth);
  return async (request) => withCors(await metadata(request));
}

/**
 * `/.well-known/oauth-protected-resource[/api/mcp]` (RFC 9728). The `mcp()` plugin serves this
 * document from its request hook, for exactly those two paths, so the request is handed to the
 * Better Auth handler unchanged.
 */
export function protectedResourceMetadataRoute(auth: Auth): RouteHandler {
  return async (request) => withCors(await auth.handler(request));
}

export function discoveryPreflight(request: Request): Promise<Response> {
  return Promise.resolve(corsPreflight(request, DISCOVERY_METHODS));
}

/**
 * Better Auth endpoints MCP clients call cross-origin without cookies: dynamic client registration,
 * token, revocation, introspection, userinfo, JWKS and the issuer-relative discovery documents.
 */
const PUBLIC_OAUTH_PATHS = [
  /\/oauth2\/(register|token|revoke|introspect|userinfo)$/,
  /\/jwks$/,
  /\/\.well-known\/[\w-]+$/,
];

export function isPublicOAuthPath(pathname: string): boolean {
  return PUBLIC_OAUTH_PATHS.some((re) => re.test(pathname));
}

/** `/api/auth/[...all]`: Better Auth, plus CORS on the public OAuth endpoints only. */
export function authApiRoutes(auth: Auth): { GET: RouteHandler; POST: RouteHandler; OPTIONS: RouteHandler } {
  const next = toNextJsHandler(auth);
  const wrap =
    (handler: RouteHandler): RouteHandler =>
    async (request) => {
      const response = await handler(request);
      return isPublicOAuthPath(new URL(request.url).pathname) ? withCors(response) : response;
    };
  return {
    GET: wrap(next.GET),
    POST: wrap(next.POST),
    OPTIONS: async (request) =>
      isPublicOAuthPath(new URL(request.url).pathname)
        ? corsPreflight(request, "GET, POST, OPTIONS")
        : new Response(null, { status: 204 }),
  };
}
