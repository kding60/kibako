import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Two projects: DOM tests (components, views, …) run in jsdom; server-side tests (MCP contract,
// auth routes, server modules) run in node, where PGlite, Better Auth and the MCP SDK expect Node
// globals. A new test folder lands in the jsdom project unless added to NODE_TESTS.
const NODE_TESTS = ["test/mcp/**/*.test.ts", "test/server/**/*.test.ts"];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "server-only": fileURLToPath(new URL("./test/server/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["test/**/*.test.{ts,tsx}"],
          exclude: NODE_TESTS,
          setupFiles: ["./test/setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: NODE_TESTS,
          // PGlite boots + migrates once per file.
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
