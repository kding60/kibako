import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Obsidian's package is only types: what is drawn in a test gets the stand-in the previews have.
  resolve: { alias: { obsidian: resolve(import.meta.dirname, "scripts/preview/obsidian.ts") } },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
