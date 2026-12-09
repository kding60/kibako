// CORS for the public, cookie-less OAuth/MCP endpoints (spec 04 §1): MCP clients call discovery,
// registration, token and /api/mcp cross-origin. `*` is safe there because none of them use cookies
// (bearer tokens / client credentials only). Never apply this to cookie-authenticated routes.

const DEFAULT_ALLOWED_HEADERS = [
  "Authorization",
  "Content-Type",
  "Accept",
  "DPoP",
  "Last-Event-ID",
  "Mcp-Protocol-Version",
  "Mcp-Session-Id",
  "Mcp-Method",
  "Mcp-Name",
].join(", ");

const EXPOSED_HEADERS = "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version, DPoP-Nonce";

/** Returns `response` with CORS headers (copied if its headers are immutable). */
export function withCors(response: Response): Response {
  let res = response;
  try {
    res.headers.set("Access-Control-Allow-Origin", "*");
  } catch {
    res = new Response(response.body, response);
    res.headers.set("Access-Control-Allow-Origin", "*");
  }
  res.headers.set("Access-Control-Expose-Headers", EXPOSED_HEADERS);
  res.headers.append("Vary", "Origin");
  return res;
}

/** 204 answer to a CORS preflight. Echoes the requested headers (header names only). */
export function corsPreflight(request: Request, methods: string): Response {
  const requested = request.headers.get("access-control-request-headers");
  const allowHeaders =
    requested && /^[\w\-, ]{1,1000}$/.test(requested) ? requested : DEFAULT_ALLOWED_HEADERS;
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers": allowHeaders,
      "Access-Control-Max-Age": "86400",
    },
  });
}
