// The helpers every check relies on. A broken helper silently weakens all of them.
import { describe, expect, it } from "vitest";
import { code, packageOf, stripComments, walk } from "../src/files.ts";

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

  it("does not hide the code after an `image/*` accept attribute (regression)", () => {
    const tail = code("apps/web/components/app/photo-field.tsx").split("\n").slice(-60).join("\n");
    expect(tail).toMatch(/[A-Za-z]{3,}/);
  });
});

describe("walk", () => {
  it("throws for a missing directory instead of returning nothing", () => {
    expect(() => walk("apps/web/does-not-exist")).toThrow(/does not exist/);
  });
});

describe("packageOf", () => {
  it.each([
    ["node:fs/promises", "node:fs"],
    ["https", "node:https"],
    ["@core/db/testing", "@core/db"],
    ["drizzle-orm/pg-core", "drizzle-orm"],
  ])("%s → %s", (spec, pkg) => {
    expect(packageOf(spec)).toBe(pkg);
  });
});
