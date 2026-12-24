import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkVault } from "@core/vault/check";
import { expect, it } from "vitest";
import { NOTEBOOK, REPO } from "../src/vault.ts";

it("the made-up vault fits the starter types, and shows every one of them", () => {
  const vault = mkdtempSync(join(tmpdir(), "kibako-notebook-"));
  try {
    cpSync(NOTEBOOK, vault, { recursive: true });
    mkdirSync(join(vault, "_types"));
    cpSync(join(REPO, "packages/vault/types"), join(vault, "_types"), { recursive: true });
    const { lines, errors } = checkVault(vault);
    expect(errors).toBe(0);
    expect(lines).toHaveLength(1); // the "OK" line: no warnings either
    const kinds = readdirSync(join(vault, "_types")).map((f) => f.replace(".md", ""));
    expect(lines[0]).toContain(`Types: ${kinds.sort().join(", ")}`);
  } finally {
    rmSync(vault, { recursive: true, force: true });
  }
});
