// The same tools for an app on this computer (Claude Desktop): node mcp.mjs <vault>
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { VaultLibrary } from "@core/vault";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { diskFiles } from "./disk.ts";
import { createVaultServer } from "./tools.ts";

const vault = process.argv[2];
if (!vault || !existsSync(join(vault, ".obsidian"))) {
  console.error("Usage: node mcp.mjs <vault>  (the folder Obsidian opens as a vault)");
  process.exit(1);
}
const library = new VaultLibrary(diskFiles(realpathSync(vault)));
const pinned = await library.pinned();
serveStdio(() => createVaultServer({ library, pinned }));
