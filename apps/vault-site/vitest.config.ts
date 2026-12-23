import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // One test builds a whole site: esbuild twice, the stylesheet, and every page.
    testTimeout: 60_000,
  },
});
