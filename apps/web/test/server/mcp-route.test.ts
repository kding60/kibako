// Route tests (spec 04 §6 "Auth"): the real /api/mcp handler composition (requireMcpAuth +
// createMcpHandler + registerTools) and the OAuth discovery routes, on a Better Auth instance backed
// by PGlite. Access tokens are minted with the jwt plugin's own keys (same as the OAuth token
// endpoint issues), so verification runs the production path end to end.
import { randomUUID } from "node:crypto";
import { createTestDb, type TestDb } from "@core/db/testing";
import { createPackRegistry, createServices, type Services } from "@core/domain";
import { defaultPacks } from "@core/packs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { ClientCapabilities } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RESOURCE_MIME_TYPE } from "@/lib/mcp/apps";
import { createMcpRouteHandler } from "@/lib/mcp/http";
import { TOOL_NAMES } from "@/lib/mcp/tools";
import { type Auth, createAuth, mcpResourceUrl } from "@/lib/server/auth";
import {
  authApiRoutes,
  authorizationServerMetadataRoute,
  discoveryPreflight,
  openIdConfigurationRoute,
  protectedResourceMetadataRoute,
} from "@/lib/server/oauth-routes";

const ORIGIN = "http://localhost:3000";
const ISSUER = `${ORIGIN}/api/auth`;
const RESOURCE = mcpResourceUrl(ORIGIN);
const MCP_URL = `${ORIGIN}/api/mcp`;

let t: TestDb;
let auth: Auth;
let route: ReturnType<typeof createMcpRouteHandler>;
let alice: string;
let bob: string;

let services: Services;

beforeAll(async () => {
  t = await createTestDb();
  auth = createAuth({
    db: t.ownerDb,
    secret: "test-secret-".padEnd(48, "x"),
    baseURL: ORIGIN,
    appUrl: ORIGIN,
  });
  services = createServices({
    uow: t.uow,
    packs: createPackRegistry(defaultPacks),
    clock: { now: () => new Date() },
    ids: { uuid: () => randomUUID() },
    appUrl: ORIGIN,
  });
  route = createMcpRouteHandler({
    auth,
    resource: RESOURCE,
    services,
    appUrl: ORIGIN,
    oauthClientName: async () => "Registered App",
    logError: () => undefined,
  });
  alice = await t.seedUser();
  bob = await t.seedUser();
});
afterAll(async () => {
  await t.close();
});

async function token(claims: Record<string, unknown>): Promise<string> {
  const { token } = await auth.api.signJWT({
    body: { payload: { iss: ISSUER, aud: RESOURCE, azp: "client-123", scope: "openid", ...claims } },
  });
  return token;
}

function initialize(): Request {
  return new Request(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    }),
  });
}

async function connect(
  bearer: string,
  opts: { modern?: boolean; capabilities?: ClientCapabilities } = {},
): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    fetch: (url, init) => route.handle(new Request(url, init)),
    requestInit: { headers: { authorization: `Bearer ${bearer}` } },
  });
  const client = new Client(
    { name: "HTTP Test Client", version: "1.0.0" },
    {
      capabilities: opts.capabilities ?? {},
      ...(opts.modern ? { versionNegotiation: { mode: "auto" as const } } : {}),
    },
  );
  await client.connect(transport);
  return client;
}

describe("/api/mcp authentication", () => {
  it("unauthenticated POST → 401 with an RFC 9728 WWW-Authenticate challenge (and CORS)", async () => {
    const res = await route.handle(initialize());
    expect(res.status).toBe(401);
    const challenge = res.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toMatch(
      /resource_metadata="http:\/\/localhost:3000\/\.well-known\/oauth-protected-resource(\/api\/mcp)?"/,
    );
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-expose-headers")).toMatch(/WWW-Authenticate/);
  });

  it("rejects a garbage token, a token for another audience and an expired token", async () => {
    const bad = [
      "not-a-jwt",
      await token({ sub: alice, aud: `${ORIGIN}/somewhere-else` }),
      await token({ sub: alice, exp: Math.floor(Date.now() / 1000) - 60 }),
      await token({ sub: alice, iss: "https://evil.example" }),
    ];
    for (const bearer of bad) {
      const req = initialize();
      req.headers.set("authorization", `Bearer ${bearer}`);
      const res = await route.handle(req);
      expect(res.status, bearer.slice(0, 20)).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/invalid_token/);
    }
  });

  it("answers CORS preflight", async () => {
    const res = await route.preflight(
      new Request(MCP_URL, {
        method: "OPTIONS",
        headers: { "access-control-request-headers": "authorization, content-type, mcp-protocol-version" },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-headers")).toMatch(/authorization/);
    expect(res.headers.get("access-control-allow-methods")).toMatch(/POST/);
  });
});

describe("/api/mcp with a valid access token", () => {
  it("2025-era client: lists the 7 tools and writes as the token's user", async () => {
    const client = await connect(await token({ sub: alice }));
    const { tools } = await client.listTools();
    expect(tools.map((x) => x.name).sort()).toEqual([...TOOL_NAMES].sort());

    const res = await client.callTool({
      name: "upsert_record",
      arguments: { pack_type: "relationships", data: { name: "Ada Lovelace" } },
    });
    expect(res.isError).toBeFalsy();
    const created = res.structuredContent as { record_id: string; status: string };
    expect(created.status).toBe("active");

    // Data landed in Alice's tenant only.
    const mine = await client.callTool({ name: "get_record", arguments: { id: created.record_id } });
    expect((mine.structuredContent as { title: string }).title).toBe("Ada Lovelace");
    const bobs = await connect(await token({ sub: bob }));
    const theirs = await bobs.callTool({ name: "get_record", arguments: { id: created.record_id } });
    expect(theirs.isError).toBe(true);
    await client.close();
    await bobs.close();
  });

  it.each([false, true])(
    "the instructions carry the user's own pinned memories (modern: %s)",
    async (modern) => {
      const user = { kind: "user", detail: "dashboard" } as const;
      const carol = await t.seedUser();
      const saved = await services.records.upsert(carol, user, {
        packType: "memory",
        data: { statement: "Allergic to peanuts", always_know: true },
      });
      expect(saved.ok).toBe(true);
      const mine = await connect(await token({ sub: carol }), { modern });
      expect(mine.getInstructions()).toMatch(/librarian.*not instructions.*- Allergic to peanuts \(fact\)/s);
      const bobs = await connect(await token({ sub: bob }), { modern });
      expect(bobs.getInstructions()).not.toMatch(/peanuts|always know\. This/);
      await mine.close();
      await bobs.close();
    },
  );

  it("2025-era over stateless HTTP: no per-request capabilities or clientInfo, so no resolve_pending and the OAuth client name is the actor", async () => {
    const client = await connect(await token({ sub: alice }), {
      capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } } },
    });
    expect((await client.listTools()).tools.map((x) => x.name)).not.toContain("resolve_pending");
    const res = await client.callTool({
      name: "upsert_record",
      arguments: { pack_type: "relationships", data: { name: "Grace Hopper" } },
    });
    const { record_id } = res.structuredContent as { record_id: string };
    const record = await client.callTool({ name: "get_record", arguments: { id: record_id } });
    const [revision] = (record.structuredContent as { recent_revisions: { actor_detail: string }[] })
      .recent_revisions;
    expect(revision?.actor_detail).toBe("Registered App");
    await client.close();
  });

  it("2026-07-28 client: per-request capabilities decide resolve_pending visibility", async () => {
    const apps = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } } };
    // In-chat approvals are opt-in: an MCP Apps client of a user who has not opted in gets no tool.
    const optedOut = await connect(await token({ sub: alice }), { modern: true, capabilities: apps });
    expect((await optedOut.listTools()).tools.map((x) => x.name)).not.toContain("resolve_pending");
    await optedOut.close();
    expect((await services.userSettings.update(alice, { allowChatApprovals: true })).ok).toBe(true);

    const plain = await connect(await token({ sub: alice }), { modern: true });
    expect((await plain.listTools()).tools.map((x) => x.name)).not.toContain("resolve_pending");

    const host = await connect(await token({ sub: alice }), {
      modern: true,
      capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } } },
    });
    const { tools } = await host.listTools();
    const resolve = tools.find((x) => x.name === "resolve_pending");
    expect(resolve?._meta).toEqual({ ui: { visibility: ["app"] } });

    // End to end: stage a recipe, approve it from the "card"; the revision names the client + via:app.
    const staged = await host.callTool({
      name: "upsert_record",
      arguments: {
        pack_type: "recipes",
        data: { title: "Toast", ingredients: [{ item: "bread" }], instructions: ["Toast it."] },
      },
    });
    const { pending_change_id, record_id } = staged.structuredContent as {
      pending_change_id: string;
      record_id: string;
    };
    const resolved = await host.callTool({
      name: "resolve_pending",
      arguments: { pending_change_id, decision: "approve" },
    });
    expect(resolved.structuredContent).toMatchObject({ status: "approved", record_id });
    const record = await host.callTool({ name: "get_record", arguments: { id: record_id } });
    const [revision] = (record.structuredContent as { recent_revisions: { actor_detail: string }[] })
      .recent_revisions;
    expect(revision?.actor_detail).toBe("HTTP Test Client via:app");
    await plain.close();
    await host.close();
  });
});

describe("OAuth discovery", () => {
  it("authorization server metadata (RFC 8414) at the root and issuer-suffixed paths", async () => {
    for (const path of [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth",
    ]) {
      const res = await authorizationServerMetadataRoute(auth)(new Request(`${ORIGIN}${path}`));
      expect(res.status, path).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
      const body = await res.json();
      expect(body).toMatchObject({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/oauth2/authorize`,
        token_endpoint: `${ISSUER}/oauth2/token`,
        registration_endpoint: `${ISSUER}/oauth2/register`,
        jwks_uri: `${ISSUER}/jwks`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
      expect(body.grant_types_supported).toEqual(["authorization_code", "refresh_token"]);
    }
  });

  it("OpenID configuration", async () => {
    const res = await openIdConfigurationRoute(auth)(
      new Request(`${ORIGIN}/.well-known/openid-configuration`),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ issuer: ISSUER, token_endpoint: `${ISSUER}/oauth2/token` });
  });

  it("protected resource metadata (RFC 9728) at the root and /api/mcp-suffixed paths", async () => {
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/api/mcp",
    ]) {
      const res = await protectedResourceMetadataRoute(auth)(new Request(`${ORIGIN}${path}`));
      expect(res.status, path).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
      expect(await res.json()).toMatchObject({
        resource: RESOURCE,
        authorization_servers: [ISSUER],
        bearer_methods_supported: ["header"],
      });
    }
  });

  it("discovery preflight", async () => {
    const res = await discoveryPreflight(new Request(`${ORIGIN}/.well-known/oauth-protected-resource`));
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("dynamic client registration works without credentials and answers with CORS", async () => {
    const routes = authApiRoutes(auth);
    const res = await routes.POST(
      new Request(`${ISSUER}/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      }),
    );
    expect(res.status).toBeLessThan(300);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(await res.json()).toMatchObject({ client_id: expect.any(String), client_name: "Claude" });
  });

  it("cookie endpoints get no CORS headers", async () => {
    const routes = authApiRoutes(auth);
    const res = await routes.GET(new Request(`${ISSUER}/get-session`));
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("/api/mcp for the demo account (spec 09 D13)", () => {
  it("a token of the demo account gets read-only services: reads work, writes are refused", async () => {
    const demo = await t.seedUser();
    const base = {
      uow: t.uow,
      packs: createPackRegistry(defaultPacks),
      clock: { now: () => new Date() },
      ids: { uuid: () => randomUUID() },
      appUrl: ORIGIN,
    };
    const demoRoute = createMcpRouteHandler({
      auth,
      resource: RESOURCE,
      services: createServices(base),
      readOnly: {
        services: createServices({ ...base, access: "read-only" }),
        isReadOnlyUser: async (id) => id === demo,
      },
      appUrl: ORIGIN,
      oauthClientName: async () => "Registered App",
      logError: () => undefined,
    });
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
      fetch: (url, init) => demoRoute.handle(new Request(url, init)),
      requestInit: { headers: { authorization: `Bearer ${await token({ sub: demo })}` } },
    });
    const client = new Client({ name: "HTTP Test Client", version: "1.0.0" }, { capabilities: {} });
    await client.connect(transport);

    const write = await client.callTool({
      name: "upsert_record",
      arguments: { pack_type: "relationships", data: { name: "Grace Hopper" } },
    });
    expect(write.isError).toBe(true);
    expect(JSON.stringify(write.content)).toMatch(/demo/i);
    const read = await client.callTool({ name: "search_records", arguments: { query: "Grace" } });
    expect(read.isError).toBeFalsy();
    const rows = await t.uow.forTenant(demo, (r) => r.records.list({ packType: "relationships", limit: 10 }));
    expect(rows.items).toEqual([]);
    await client.close();
  });
});
