// Dependency direction: domain ← packs/media/db ← web. Domain is pure TS + zod.
import { describe, expect, it } from "vitest";
import { importsOf, packageOf, read, relativeImportsOf, walk } from "../src/files.ts";

type Rule = { dirs: string[]; allow: (pkg: string, file: string) => boolean; why: string };

const UI_OR_DB = new Set(["next", "react", "react-dom", "drizzle-orm", "@core/db", "@app/web"]);

const rules: Record<string, Rule> = {
  "@core/domain": {
    dirs: ["packages/domain/src", "packages/domain/test"],
    allow: (pkg, file) =>
      pkg === "zod" ||
      ((file.includes("/test/") || file.includes("/src/testing/")) &&
        (pkg === "vitest" || pkg.startsWith("node:"))),
    why: "domain depends only on zod (vitest/node only in test helpers); never packs, db, media, Next, React or Drizzle",
  },
  "@core/packs": {
    dirs: ["packages/packs/src"],
    allow: (pkg) => ["@core/domain", "zod"].includes(pkg) || pkg.startsWith("node:"),
    why: "packs depend only on domain + zod",
  },
  "@core/vault": {
    dirs: ["packages/vault/src"],
    allow: (pkg) => ["@core/domain", "zod", "yaml"].includes(pkg),
    why: "vault turns text into records: domain + zod + yaml, no files, Obsidian or UI (cli/ reads the disk)",
  },
  "@app/obsidian": {
    dirs: ["apps/obsidian/src"],
    allow: (pkg) => !["next", "@core/db", "@core/media", "@core/packs", "drizzle-orm"].includes(pkg),
    why: "the plugin reads markdown through Obsidian: never the database, the built-in packs or Next",
  },
  "@app/vault-server": {
    dirs: ["apps/vault-server/src"],
    allow: (pkg) =>
      ["@core/vault", "@modelcontextprotocol/server", "zod"].includes(pkg) || pkg.startsWith("node:"),
    why: "the assistant server is a thin door to @core/vault: every rule about writes lives there",
  },
  "@app/vault-site": {
    dirs: ["apps/vault-site/src"],
    allow: (pkg) => !["next", "@core/db", "@core/packs", "drizzle-orm"].includes(pkg),
    why: "the public site is made from markdown alone: never the database, the built-in packs or Next",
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

describe("relative imports", () => {
  // `../../db/src/x.ts` compiles but bypasses every package-level rule above.
  const roots = [
    "packages/domain",
    "packages/packs",
    "packages/db",
    "packages/media",
    "packages/vault",
    "apps/web",
    "apps/obsidian",
    "apps/vault-server",
    "apps/vault-site",
    "tooling/view-bundle",
    "tooling/repo-checks",
  ];
  it.each(roots)("never leave %s", (root) => {
    const escapes = walk(root).flatMap((file) =>
      relativeImportsOf(file)
        .filter((target) => !target.startsWith(`${root}/`))
        .map((target) => `${file} → ${target}`),
    );
    expect(escapes).toEqual([]);
  });
});

describe("@core/domain package.json", () => {
  it("has zod as its only runtime dependency", () => {
    const pkg = JSON.parse(read("packages/domain/package.json")) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(["zod"]);
  });
});

describe("apps/web → persistence and heavy infra", () => {
  // Pages, components, server actions and MCP tools reach data only through domain services
  // (`getServices`, `withTenantBatch`). Direct @core/db imports are the composition root's job.
  const ALLOWED = [
    /^apps\/web\/lib\/server\/(db|auth|container)\.ts$/,
    /^apps\/web\/lib\/server\/demo\//,
    /^apps\/web\/app\/api\/cron\//,
    /^apps\/web\/(test|e2e)\//,
  ];
  it("@core/db is imported only by the composition root and infra adapters", () => {
    const offenders = walk("apps/web")
      .filter((f) => !ALLOWED.some((re) => re.test(f)))
      .filter((f) => importsOf(f).some((s) => packageOf(s) === "@core/db"));
    expect(offenders).toEqual([]);
  });
  it("drizzle-orm, sharp and parse5 are never imported directly by the web app", () => {
    const offenders = walk("apps/web").filter((f) =>
      importsOf(f).some((s) => ["drizzle-orm", "sharp", "parse5"].includes(packageOf(s))),
    );
    expect(offenders).toEqual([]);
  });
});
