// The server for assistants that can't reach the vault's files (claude.ai, ChatGPT, phones).
import { type VaultFiles, VaultLibrary } from "@core/vault";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createOAuth, type OAuthOptions } from "./oauth.ts";
import { createVaultServer } from "./tools.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
};

function withCors(response: Response): Response {
  const res = new Response(response.body, response);
  for (const [name, value] of Object.entries(CORS)) res.headers.set(name, value);
  return res;
}

/** A call or message on a connection that is already made. */
async function isRoutine(request: Request): Promise<boolean> {
  const body: unknown = await request.json().catch(() => null);
  const messages = [body].flat() as ({ method?: unknown } | null)[];
  return messages.every((m) => typeof m?.method === "string" && /^(tools|notifications)\//.test(m.method));
}

export function createHttpServer(
  options: OAuthOptions & { files: VaultFiles },
): (request: Request) => Promise<Response> {
  const oauth = createOAuth(options);
  const library = new VaultLibrary(options.files, { direct: options.direct === true });
  const logError = (error: unknown) => console.error("[vault]", error);

  async function mcp(request: Request): Promise<Response> {
    const caller = oauth.verify(request);
    if (!caller) return oauth.challenge();
    // They go out when an assistant connects, not with every tool call.
    const connecting = request.method === "POST" && !(await isRoutine(request.clone()));
    // Without them the assistant still works; it just isn't told anything up front.
    const pinned = connecting
      ? await library.pinned().catch((error: unknown) => {
          logError(error);
          return [];
        })
      : [];
    const handler = createMcpHandler(
      () => createVaultServer({ library, pinned, clientName: caller.name, logError }),
      { legacy: "stateless", onerror: logError },
    );
    return handler.fetch(request);
  }

  return async (request) => {
    const path = new URL(request.url).pathname.replace(/(.)\/$/, "$1");
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...CORS,
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers":
            "Authorization, Content-Type, Accept, Last-Event-ID, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
          "Access-Control-Max-Age": "86400",
        },
      });
    try {
      if (path === "/mcp") return withCors(await mcp(request));
      const signIn = await oauth.handle(request, path);
      // The page the person types the key into is never readable from another site.
      if (signIn) return path === "/authorize" ? signIn : withCors(signIn);
      if (path === "/") return new Response("Kibako vault server. Connect an assistant to /mcp.\n");
      return new Response("Not found\n", { status: 404 });
    } catch (error) {
      logError(error);
      return new Response("Something went wrong\n", { status: 500 });
    }
  };
}
