import { McpServer } from "@modelcontextprotocol/server";
import pkg from "../../package.json" with { type: "json" };
import { registerRecordCard } from "./apps.ts";
import { registerTools, type ToolDeps } from "./tools.ts";

export const SERVER_NAME = "kibako";
export const SERVER_VERSION: string = pkg.version;

/** Server `instructions` (spec 04 §2): sent to the client once and usually shown to the model. */
export const SERVER_INSTRUCTIONS =
  "You are the librarian for the user's Kibako, their structured second brain. Call get_schema (no args) to list packs, " +
  "then get_schema(pack_type) before writing. Search before creating. Writes are validated; fix reported " +
  "fields and retry. Some writes are staged for the user's approval instead of being applied; tell the user " +
  "and share the receipt. Use revert_record only when the user asks to undo something.";

/** A fresh MCP server with every tool + the preview card resource (one per HTTP request / test connection). */
export function createMcpServer(deps: ToolDeps): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerTools(server, deps);
  registerRecordCard(server);
  return server;
}
