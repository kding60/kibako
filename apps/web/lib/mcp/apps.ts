// MCP Apps extension (io.modelcontextprotocol/ui) helpers. Constants and registration helpers come
// from the official `@modelcontextprotocol/ext-apps` server entry so they track the extension spec.
import {
  getUiCapability,
  RESOURCE_MIME_TYPE,
  RESOURCE_URI_META_KEY,
  registerAppResource,
} from "@modelcontextprotocol/ext-apps/server";
import type { ClientCapabilities, McpServer } from "@modelcontextprotocol/server";
import { RECORD_CARD_URI, recordCardHtml } from "./card-app.ts";

export { RECORD_CARD_URI, RESOURCE_MIME_TYPE };

/**
 * Tool `_meta` for an app-only tool: hosts hide it from the model and only let the server's own
 * UI (the MCP Apps iframe) call it. Spec: McpUiToolMeta.visibility ("model" | "app").
 */
export const APP_ONLY_TOOL_META = { ui: { visibility: ["app"] } } as const;

/**
 * Tool `_meta` linking a tool to the record preview card (`McpUiToolMeta.resourceUri`), plus the
 * legacy flat key older hosts read (what ext-apps' `registerAppTool` also sets).
 */
export const RECORD_CARD_TOOL_META = {
  ui: { resourceUri: RECORD_CARD_URI },
  [RESOURCE_URI_META_KEY]: RECORD_CARD_URI,
} as const;

/**
 * Resource `_meta.ui`: no network of any kind (empty CSP domain lists = the extension's secure
 * default, stated explicitly), and the card draws its own index-card border.
 */
export const RECORD_CARD_RESOURCE_META = {
  ui: {
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] },
    prefersBorder: false,
  },
};

/**
 * True when the client declared the MCP Apps extension with HTML app support:
 * `capabilities.extensions["io.modelcontextprotocol/ui"].mimeTypes` contains
 * `text/html;profile=mcp-app` (the extension requires hosts to list it).
 */
export function supportsMcpApps(capabilities: ClientCapabilities | null | undefined): boolean {
  const ui = getUiCapability(capabilities);
  return Array.isArray(ui?.mimeTypes) && ui.mimeTypes.includes(RESOURCE_MIME_TYPE);
}

let cardHtml: string | undefined;

/** Registers `ui://kibako/record-card` (static shell; data arrives with each tool result). */
export function registerRecordCard(server: McpServer): void {
  registerAppResource(
    server,
    "Record preview card",
    RECORD_CARD_URI,
    {
      description: "Preview of a Kibako record or pending change, with Approve/Reject when enabled.",
      mimeType: RESOURCE_MIME_TYPE,
      _meta: RECORD_CARD_RESOURCE_META,
    },
    async () => {
      cardHtml ??= recordCardHtml();
      return {
        contents: [
          {
            uri: RECORD_CARD_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: cardHtml,
            _meta: RECORD_CARD_RESOURCE_META,
          },
        ],
      };
    },
  );
}
