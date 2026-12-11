/** C5/C6: the main entry exposes only the intended surface and never loads PGlite. */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import * as api from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));

/** Every module statically reachable from `entry` through relative imports, with its bare imports. */
function moduleGraph(entry: string): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    const src = readFileSync(file, "utf8");
    const specs = [...src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+"([^"]+)"/g)].map(
      (m) => m[1] as string,
    );
    seen.set(
      file,
      specs.filter((s) => !s.startsWith(".")),
    );
    for (const s of specs) if (s.startsWith(".")) visit(resolve(dirname(file), s));
  };
  visit(entry);
  return seen;
}

describe("@core/db public API", () => {
  it("exports exactly the documented runtime surface (no withTenant / Tx / driver internals)", () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        "DrizzleUnitOfWork",
        "IdConflictError",
        "InvalidCursorError",
        "RecordNotFoundError",
        "StaleStateError",
        "UnsafeRuntimeRoleError",
        "assertRuntimeRoleSafe",
        "authSchema",
        "closeDb",
        "createDb",
        // Public demo (spec 09): owner-connection queries on Better Auth's tables.
        "deleteExpiredDemoSessions",
        "demoSessionEntriesSince",
        "findUserEmail",
        "findUserIdByEmail",
        // Single-user sign-up: whether the owner account exists.
        "hasAccountBesides",
        "listUserIds",
      ].sort(),
    );
  });

  it("the main entry's module graph never imports PGlite (keeps it out of app bundles)", () => {
    const graph = moduleGraph(resolve(here, "../src/index.ts"));
    expect(graph.size).toBeGreaterThan(5);
    const bare = [...graph.values()].flat();
    expect(bare.filter((s) => s.includes("pglite"))).toEqual([]);
    expect(bare).toContain("drizzle-orm/node-postgres");
  });

  it("repository errors are the shared @core/domain classes", async () => {
    const domain = await import("@core/domain");
    expect(api.InvalidCursorError).toBe(domain.InvalidCursorError);
    expect(api.StaleStateError).toBe(domain.StaleStateError);
    expect(api.RecordNotFoundError).toBe(domain.RecordNotFoundError);
    expect(api.IdConflictError).toBe(domain.IdConflictError);
  });
});

describe("connection pools", () => {
  it.each([
    ["node-postgres", "postgres://x@localhost:1/db"],
    ["neon-serverless", "postgres://x@ep-x.neon.tech/db"],
  ])("%s: an idle-client 'error' is logged, not thrown", async (_driver, url) => {
    const db = api.createDb({ url });
    const pool = (db as unknown as { $client: NodeJS.EventEmitter }).$client;
    expect(pool.listenerCount("error")).toBeGreaterThanOrEqual(1);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(() =>
        pool.emit("error", new Error("terminating connection due to administrator command")),
      ).not.toThrow();
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("[db]"),
        "terminating connection due to administrator command",
      );
    } finally {
      log.mockRestore();
      await api.closeDb(db);
    }
  });
});
