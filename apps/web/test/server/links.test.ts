import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEPLOY_URL } from "@/lib/links";

const ROOT = join(__dirname, "../../../..");

describe("the Deploy to Vercel link", () => {
  it.each(["README.md", "docs/self-hosting.md"])("is the same in %s as on /run-your-own", (file) => {
    expect(readFileSync(join(ROOT, file), "utf8")).toContain(`(${DEPLOY_URL})`);
  });
});
