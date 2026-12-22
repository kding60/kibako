import { McpServer } from "@modelcontextprotocol/server";
import pkg from "../../package.json" with { type: "json" };
import { registerRecordCard } from "./apps.ts";
import { serverInstructions } from "./instructions.ts";
import { registerTools, type ToolDeps } from "./tools.ts";

export const SERVER_NAME = "kibako";
export const SERVER_VERSION: string = pkg.version;

/** A fresh MCP server with every tool + the preview card resource (one per HTTP request / test connection). */
export function createMcpServer(deps: ToolDeps): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: serverInstructions(deps.pinnedContext) },
  );
  registerTools(server, deps);
  registerRecordCard(server);
  return server;
}
