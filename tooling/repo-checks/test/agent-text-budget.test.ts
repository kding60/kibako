// Agent-facing prose is a budgeted exception. A rule a check can decide belongs in this package, not in
// a document (see tooling/agent-eval for the 2026-12-09 ablation and its limits).
import { statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, trackedFiles } from "../src/files.ts";

/** The only agent-instruction files allowed, each with a byte cap. */
const BUDGET: Record<string, number> = {
  "CLAUDE.md": 3200,
  "DESIGN.md": 4000,
};

/** Files that coding agents load or are pointed at as instructions. Case-insensitive. */
const INSTRUCTION_FILE =
  /(^|\/)(claude(\.local)?\.md|agents\.md|design\.md|gemini\.md|\.cursorrules|\.windsurfrules|copilot-instructions\.md)$|(^|\/)\.cursor\/rules\/|(^|\/)\.claude\/(skills|rules|commands|agents)\/|(^|\/)docs\/specs\//i;

describe("agent instruction text", () => {
  const files = trackedFiles();

  it("only budgeted instruction files are tracked", () => {
    expect(files.filter((f) => INSTRUCTION_FILE.test(f) && !(f in BUDGET))).toEqual([]);
  });

  it.each(Object.entries(BUDGET))("%s stays under %i bytes (judgment calls only)", (file, max) => {
    if (!files.includes(file)) return;
    expect(statSync(join(ROOT, file)).size).toBeLessThanOrEqual(max);
  });

  it("CLAUDE.md exists (sanity: the pattern above is case-insensitive and would flag a renamed copy)", () => {
    expect(files).toContain("CLAUDE.md");
  });
});
