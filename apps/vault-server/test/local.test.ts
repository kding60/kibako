// The server as an app on this computer starts it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, beforeEach, expect, it } from "vitest";

const SERVER = fileURLToPath(new URL("../src/local.ts", import.meta.url));
const PLAN = "# Plan\n\n## Day 1\n- Press\n\n## Day 2\n- Squat\n";
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kibako-local-"));
  for (const folder of [".obsidian", "life", "my archive"]) mkdirSync(join(root, folder));
  writeFileSync(join(root, "life/Plan.md"), PLAN);
  writeFileSync(join(root, "my archive/Old plan.md"), PLAN);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function started(...more: string[]) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [SERVER, root, ...more] }),
  );
  const call = async (name: string, args: object) => {
    const { content } = await client.callTool({ name, arguments: { ...args } });
    return (content as { text: string }[])[0]?.text ?? "";
  };
  return { client, call };
}

it("has notes without a type only when it is started with them, and not those in the folders named", async () => {
  const [few, all] = await Promise.all([started("Claude"), started("Claude", "--all-notes", "my archive")]);
  expect(await few.call("search_notes", { query: "press" })).toBe("No notes match.");
  expect(await few.call("create_note", { name: "Trip", text: "Pack." })).toMatch(/type/);
  expect(few.client.getInstructions()).not.toContain("without a type");

  expect(await all.call("search_notes", { query: "press" })).toBe(
    "- life/Plan.md (no type): Plan\n  - Press",
  );
  const added = { path: "life/Plan.md", old_text: "- Press", new_text: "- Press\n- Row" };
  expect(await all.call("change_note", added)).toBe("Saved life/Plan.md.");
  expect(readFileSync(join(root, "life/Plan.md"), "utf8")).toBe(PLAN.replace("- Press", "- Press\n- Row"));
  expect(await all.call("create_note", { name: "Trip", text: "Pack." })).toBe("Saved inbox/Trip.md.");
  expect(all.client.getInstructions()).toContain("without a type");
  await Promise.all([few.client.close(), all.client.close()]);
});

it("changes what is there at once only when it is started so, and suggests it when the user wants to see it", async () => {
  const note = join(root, "life/Plan.md");
  const [asks, named, direct] = await Promise.all([
    started("Claude", "--all-notes"),
    started("Claude", "--direct", "--all-notes", "my archive"),
    started("--direct"),
  ]);
  const change = { path: "life/Plan.md", old_text: "- Press", new_text: "- Row" };
  expect(await asks.call("change_note", change)).toMatch(/^Not changed yet/);
  expect(readFileSync(note, "utf8")).toBe(PLAN);
  expect(asks.client.getInstructions()).not.toContain("lets you change");

  const added = { path: "life/Plan.md", old_text: "- Squat", new_text: "- Squat\n- Rest" };
  expect(await named.call("change_note", { ...added, wait_for_approval: true })).toMatch(/^Not changed yet/);
  expect(await named.call("change_note", change)).toBe("Changed life/Plan.md.");
  expect(readFileSync(note, "utf8")).toBe(PLAN.replace("- Press", "- Row"));
  expect(await named.call("search_notes", { query: "old" })).toBe("No notes match.");

  // Without a name too, as another app starts it.
  expect(direct.client.getInstructions()).toContain("lets you change");
  expect(await direct.call("search_notes", { query: "row" })).toBe("No notes match.");
  await Promise.all([asks, named, direct].map(({ client }) => client.close()));
});
