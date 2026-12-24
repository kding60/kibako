// The helpers every check relies on. A broken helper silently weakens all of them.
import { describe, expect, it } from "vitest";
import { packageOf, stripComments, walk } from "../src/files.ts";

describe("stripComments", () => {
  it("removes comments but keeps glob strings, URLs, regex literals and line numbers", () => {
    const src = `const a = "image/*"; // tail\n/* block */ const u = "http://x/y"; const r = /\\/\\//;\nconst el = <div>{/* jsx */}<span className="keep" /></div>;\n`;
    const out = stripComments(src);
    expect(out).toContain('"image/*"');
    expect(out).toContain('"http://x/y"');
    expect(out).toContain("keep");
    expect(out).not.toMatch(/tail|block|jsx/);
    expect(out.split("\n")).toHaveLength(src.split("\n").length);
  });

  it("does not hide the code after an `image/*` attribute (regression)", () => {
    const src = `const el = <input accept="image/*" />;\nconst kept = 1; /* gone */\n`;
    expect(stripComments(src)).toContain("const kept = 1;");
  });
});

describe("walk", () => {
  it("throws for a missing directory instead of returning nothing", () => {
    expect(() => walk("apps/does-not-exist")).toThrow(/does not exist/);
  });
});

describe("packageOf", () => {
  it.each([
    ["node:fs/promises", "node:fs"],
    ["https", "node:https"],
    ["@core/views/css", "@core/views"],
    ["react-dom/client", "react-dom"],
  ])("%s → %s", (spec, pkg) => {
    expect(packageOf(spec)).toBe(pkg);
  });
});
