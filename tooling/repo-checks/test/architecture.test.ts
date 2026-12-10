// Dependency direction (spec 00 §4.2): domain ← packs/media/db ← web. Domain is pure TS + zod.
import { describe, expect, it } from "vitest";
import { importsOf, packageOf, read, walk } from "../src/files.ts";

type Rule = { dirs: string[]; allow: (pkg: string, file: string) => boolean; why: string };

const UI_OR_DB = new Set(["next", "react", "react-dom", "drizzle-orm", "@core/db", "@app/web"]);

const rules: Record<string, Rule> = {
  "@core/domain": {
    dirs: ["packages/domain/src", "packages/domain/test"],
    allow: (pkg, file) =>
      pkg === "zod" ||
      ((file.includes("/test/") || file.includes("/src/testing/")) && (pkg === "vitest" || pkg === "node:")),
    why: "domain depends only on zod (vitest/node only in test helpers); it must never import packs, db, media, Next, React or Drizzle",
  },
  "@core/packs": {
    dirs: ["packages/packs/src"],
    allow: (pkg) => ["@core/domain", "zod", "node:"].includes(pkg),
    why: "packs depend only on domain + zod",
  },
  "@core/media": {
    dirs: ["packages/media/src"],
    allow: (pkg) => !UI_OR_DB.has(pkg) && pkg !== "@core/packs",
    why: "media is an adapter: domain + infra libs, never db/packs/web/UI",
  },
  "@core/db": {
    dirs: ["packages/db/src"],
    allow: (pkg) => !["next", "react", "react-dom", "@app/web"].includes(pkg),
    why: "db never imports the web app or UI frameworks",
  },
};

describe.each(Object.entries(rules))("%s imports", (_name, rule) => {
  it(rule.why, () => {
    const violations = rule.dirs
      .flatMap((d) => walk(d))
      .flatMap((file) =>
        importsOf(file)
          .filter((spec) => !rule.allow(packageOf(spec), file))
          .map((spec) => `${file} → ${spec}`),
      );
    expect(violations).toEqual([]);
  });
});

describe("@core/domain package.json", () => {
  it("has zod as its only runtime dependency", () => {
    const pkg = JSON.parse(read("packages/domain/package.json")) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(["zod"]);
  });
});

describe("apps/web → @core/db", () => {
  // Pages, components, server actions and MCP tools reach data only through domain services
  // (`getServices`, `withTenantBatch`). Direct @core/db imports are the composition root's job.
  const ALLOWED = [
    /^apps\/web\/lib\/server\/(db|auth|container)\.ts$/,
    /^apps\/web\/lib\/server\/demo\//,
    /^apps\/web\/app\/api\/cron\//,
    /^apps\/web\/(test|e2e|scripts)\//,
  ];
  it("is imported only by the composition root and infra adapters", () => {
    const offenders = walk("apps/web")
      .filter((f) => !ALLOWED.some((re) => re.test(f)))
      .filter((f) => importsOf(f).some((s) => packageOf(s) === "@core/db"));
    expect(offenders).toEqual([]);
  });
});
