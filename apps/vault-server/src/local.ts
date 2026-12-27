// The same tools for an app on this computer (Claude Desktop, Kibako AI):
// node mcp.mjs <vault> [name [--all-notes [folder to leave out]...]]
// The panel gives its `name`, which a suggestion is from. It has no way to the web, so an address that would load
// something can only come out of what it read: the person sees that first. With `--all-notes` it has notes without a
// type too, which is the person's choice in Kibako's settings.
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { VaultLibrary } from "@core/vault";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { diskFiles } from "./disk.ts";
import { createVaultServer } from "./tools.ts";

const [vault, clientName, all, ...leaveOut] = process.argv.slice(2);
if (!vault || !existsSync(join(vault, ".obsidian"))) {
  console.error("Usage: node mcp.mjs <vault> [name]  (the folder Obsidian opens as a vault)");
  process.exit(1);
}
const library = new VaultLibrary(diskFiles(realpathSync(vault)), {
  askAboutWeb: clientName !== undefined,
  ...(all === "--all-notes" ? { allNotes: { leaveOut } } : {}),
});
const pinned = await library.pinned();
serveStdio(() => createVaultServer({ library, pinned, ...(clientName ? { clientName } : {}) }));
