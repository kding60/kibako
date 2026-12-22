// MCP contract-test harness: SDK Client ⇄ InMemoryTransport ⇄ McpServer (registerTools) ⇄ real domain
// services ⇄ DrizzleUnitOfWork on PGlite (RLS as app_user) with the real defaultPacks.
import { randomUUID } from "node:crypto";
import { createTestDb, type TestDb } from "@core/db/testing";
import { createPackRegistry, createServices, type Services } from "@core/domain";
import { defaultPacks } from "@core/packs";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { CallToolResult, ClientCapabilities } from "@modelcontextprotocol/server";
import { expect } from "vitest";
import { RESOURCE_MIME_TYPE } from "@/lib/mcp/apps";
import { createMcpServer } from "@/lib/mcp/server";
import { loadChatApprovalsAllowed, loadPinnedContext } from "@/lib/mcp/tools";

export const APP_URL = "https://brain.test";

export const MCP_APPS_CAPABILITIES: ClientCapabilities = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } },
};

export interface Harness {
  db: TestDb;
  services: Services;
  logged: unknown[];
  connect(userId: string, opts?: ConnectOptions): Promise<Client>;
  close(): Promise<void>;
}

export interface ConnectOptions {
  clientName?: string;
  capabilities?: ClientCapabilities;
}

export async function createHarness(): Promise<Harness> {
  const db = await createTestDb();
  let n = 0;
  const services = createServices({
    uow: db.uow,
    packs: createPackRegistry(defaultPacks),
    clock: { now: () => new Date() },
    ids: { uuid: () => randomUUID() },
    appUrl: APP_URL,
  });
  const logged: unknown[] = [];
  const open: Client[] = [];
  return {
    db,
    services,
    logged,
    async connect(userId, opts = {}) {
      const server = createMcpServer({
        services,
        appUrl: APP_URL,
        // Loaded once per connection here (per request over HTTP): toggle the setting, then reconnect.
        chatApprovalsAllowed: await loadChatApprovalsAllowed(services, userId),
        pinnedContext: await loadPinnedContext(services, userId),
        resolveUser: () => ({ userId, oauthClientName: "OAuth Fallback App" }),
        logError: (_message, error) => logged.push(error),
      });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      const client = new Client(
        { name: opts.clientName ?? `test-client-${++n}`, version: "1.0.0" },
        // A hand-connected McpServer speaks the 2025 era (initialize handshake); the 2026-07-28
        // per-request era is covered through the HTTP route (test/server/mcp-route.test.ts).
        { capabilities: opts.capabilities ?? {} },
      );
      await client.connect(clientTransport);
      open.push(client);
      return client;
    },
    async close() {
      await Promise.all(open.map((c) => c.close()));
      await db.close();
    },
  };
}

export type ToolCallResult = CallToolResult & { structuredContent?: Record<string, unknown> };

export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCallResult> {
  return (await client.callTool({ name, arguments: args })) as ToolCallResult;
}

export function textOf(result: CallToolResult): string {
  return result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
}

/** Asserts success and returns structuredContent. */
export function ok(result: ToolCallResult): Record<string, unknown> {
  if (result.isError) throw new Error(`expected success, got error: ${textOf(result)}`);
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent as Record<string, unknown>;
}

/** Asserts an isError result and returns structuredContent. */
export function fail(result: ToolCallResult): Record<string, unknown> {
  expect(result.isError, `expected error, got: ${textOf(result)}`).toBe(true);
  return (result.structuredContent ?? {}) as Record<string, unknown>;
}
