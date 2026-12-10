// Agent-facing prose is a budgeted exception (ablation 2026-12-09: specs/DESIGN.md/skills/AGENTS.md did not
// beat a minimal CLAUDE.md by the pre-registered margin, and agents kept appending changelog to them).
// A rule a check can decide belongs in this package, not in a document.
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, walk } from "../src/files.ts";

const CLAUDE_MD_MAX_BYTES = 3000;

describe("agent instruction text", () => {
  it(`root CLAUDE.md stays under ${CLAUDE_MD_MAX_BYTES} bytes (judgment calls only)`, () => {
    expect(statSync(join(ROOT, "CLAUDE.md")).size).toBeLessThanOrEqual(CLAUDE_MD_MAX_BYTES);
  });

  it("no other instruction files: nested CLAUDE.md/AGENTS.md, DESIGN.md, docs/specs, cursor rules", () => {
    const found = [
      ...walk(".", /^(CLAUDE|AGENTS)\.md$/).filter((f) => f !== "CLAUDE.md"),
      ...["DESIGN.md", "docs/specs", ".cursorrules", ".cursor/rules"].filter((p) =>
        existsSync(join(ROOT, p)),
      ),
    ];
    expect(found).toEqual([]);
  });
});
