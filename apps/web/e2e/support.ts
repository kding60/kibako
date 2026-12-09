// Helpers for the Playwright smoke run: console-error guard, the real OAuth 2.1 + PKCE flow of an
// MCP client (DCR → authorize → consent in the browser → token), and an MCP SDK client over HTTP.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { CallToolResult, ClientCapabilities } from "@modelcontextprotocol/server";
import { expect, type Page } from "@playwright/test";

export const SCREEN_DIR = process.env.E2E_SCREENSHOT_DIR ?? join(process.cwd(), "test-results", "screens");
mkdirSync(SCREEN_DIR, { recursive: true });

/**
 * Fails the test on any browser console error or uncaught page error (e.g. React's "Encountered a
 * script tag …", hydration mismatches). Call once per page; check with `assertNoConsoleErrors`.
 */
export function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`[console] ${msg.text()} (${page.url()})`);
  });
  page.on("pageerror", (error) => errors.push(`[pageerror] ${error.message} (${page.url()})`));
  return errors;
}

export function assertNoConsoleErrors(errors: string[]): void {
  expect(errors, "browser console errors").toEqual([]);
}

const b64u = (b: Buffer) => b.toString("base64url");
const REDIRECT_URI = "http://127.0.0.1:53682/callback";

export interface OAuthResult {
  accessToken: string;
  consentUrl: string;
}

/**
 * Runs an MCP client's OAuth flow against the app, with the browser `page` (signed in) acting as the
 * user's browser: DCR (cookie-less, from Node) → /authorize in the page → consent page → Approve →
 * redirect to the loopback callback (intercepted) → token exchange with the PKCE verifier.
 */
export async function authorizeMcpClient(
  page: Page,
  baseURL: string,
  clientName: string,
  onConsent?: (page: Page) => Promise<void>,
): Promise<OAuthResult> {
  const unauth = await fetch(`${baseURL}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  expect(unauth.status).toBe(401);
  const prmUrl = /resource_metadata="([^"]+)"/.exec(unauth.headers.get("www-authenticate") ?? "")?.[1];
  expect(prmUrl).toBeTruthy();
  const prm = (await (await fetch(prmUrl as string)).json()) as {
    resource: string;
    authorization_servers: string[];
  };
  const issuer = new URL(prm.authorization_servers[0] as string);
  const asm = (await (
    await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`)
  ).json()) as { registration_endpoint: string; authorization_endpoint: string; token_endpoint: string };

  const reg = (await (
    await fetch(asm.registration_endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: clientName,
        redirect_uris: [REDIRECT_URI],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    })
  ).json()) as { client_id: string };
  expect(reg.client_id).toBeTruthy();

  const verifier = b64u(randomBytes(32));
  const challenge = b64u(createHash("sha256").update(verifier).digest());
  const state = b64u(randomBytes(8));
  const query = new URLSearchParams({
    response_type: "code",
    client_id: reg.client_id,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    scope: "openid profile email offline_access",
    resource: prm.resource,
  });

  // The loopback "client" that receives the code.
  let callbackUrl: string | undefined;
  await page.route("http://127.0.0.1:53682/**", (route) => {
    callbackUrl = route.request().url();
    return route.fulfill({ status: 200, contentType: "text/plain", body: "ok" });
  });
  await page.goto(`${asm.authorization_endpoint}?${query}`);
  await page.waitForURL(/\/oauth\/consent/);
  const consentUrl = page.url();
  await expect(page.getByText(clientName)).toBeVisible();
  if (onConsent) await onConsent(page);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => callbackUrl, { message: "redirect to the client's callback" }).toBeTruthy();
  const callback = new URL(callbackUrl as string);
  expect(callback.searchParams.get("state")).toBe(state);

  const token = (await (
    await fetch(asm.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: callback.searchParams.get("code") ?? "",
        redirect_uri: REDIRECT_URI,
        client_id: reg.client_id,
        code_verifier: verifier,
        resource: prm.resource,
      }),
    })
  ).json()) as { access_token?: string };
  expect(token.access_token).toBeTruthy();
  return { accessToken: token.access_token as string, consentUrl };
}

export const MCP_APPS_CAPABILITIES: ClientCapabilities = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
};

export async function mcpClient(
  baseURL: string,
  token: string,
  opts: { name?: string; capabilities?: ClientCapabilities } = {},
): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseURL}/api/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  const client = new Client(
    { name: opts.name ?? "Playwright Agent", version: "1.0.0" },
    // 2026-07-28 per-request era: capabilities travel with every request (what MCP Apps hosts speak;
    // 2025-era clients over stateless HTTP never get resolve_pending, spec 04 Deviations (M4a) 2).
    { capabilities: opts.capabilities ?? {}, versionNegotiation: { mode: "auto" } },
  );
  await client.connect(transport);
  return client;
}

export type ToolResult = CallToolResult & { structuredContent?: Record<string, unknown> };

export async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const result = (await client.callTool({ name, arguments: args })) as ToolResult;
  const text = result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
  expect(result.isError, `${name} failed: ${text}`).toBeFalsy();
  return result;
}
