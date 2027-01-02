// The same tools for an app on this computer (Claude Desktop, Kibako AI):
// node mcp.mjs <vault> [name] [--direct] [--all-notes [folder to leave out]...]
// The panel gives its `name`, which a suggestion is from. It has no way to the web, so an address that would load
// something can only come out of what it read: the person sees that first. With `--all-notes` it has notes without a
// type too, and with `--direct` it changes what is there without asking: both are the person's choice, for Kibako AI
// in Kibako's settings.
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { VaultLibrary } from "@core/vault";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { diskFiles } from "./disk.ts";
import { createVaultServer } from "./tools.ts";

const [vault, ...rest] = process.argv.slice(2);
const clientName = rest[0]?.startsWith("--") ? undefined : rest.shift();
const direct = rest[0] === "--direct";
if (direct) rest.shift();
const [all, ...leaveOut] = rest;
// A word that is not understood could be a choice the person thinks they made.
if (!vault || (all !== undefined && all !== "--all-notes") || !existsSync(join(vault, ".obsidian"))) {
  console.error(
    "Usage: node mcp.mjs <vault> [name] [--direct]  (in this order; <vault> is the folder Obsidian opens)",
  );
  process.exit(1);
}
const library = new VaultLibrary(diskFiles(realpathSync(vault)), {
  askAboutWeb: clientName !== undefined,
  direct,
  ...(all === "--all-notes" ? { allNotes: { leaveOut } } : {}),
});
const pinned = await library.pinned();
serveStdio(() => createVaultServer({ library, pinned, ...(clientName ? { clientName } : {}) }));
