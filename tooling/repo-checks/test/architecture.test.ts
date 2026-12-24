// Dependency direction: domain ← vault, views ← the plugin, the assistant server and the public site.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importsOf, packageOf, ROOT, read, relativeImportsOf, walk } from "../src/files.ts";

type Rule = { dir: string; allow: (pkg: string, spec: string) => boolean; why: string };

const node = (pkg: string) => pkg.startsWith("node:");

const rules: Record<string, Rule> = {
  "@core/domain": {
    dir: "packages/domain/src",
    allow: (pkg) => pkg === "zod",
    why: "domain depends only on zod",
  },
  "@core/vault": {
    dir: "packages/vault/src",
    allow: (pkg) => ["@core/domain", "zod", "yaml"].includes(pkg),
    why: "vault turns text into records: no files, Obsidian or UI (cli/ reads the disk)",
  },
  "@core/views": {
    dir: "packages/views/src",
    allow: (pkg) => ["@core/domain", "react", "cn", "lucide-react"].includes(pkg),
    why: "the views get plain data and a ViewHost: never the vault, Obsidian or the page around them",
  },
  "@app/obsidian": {
    dir: "apps/obsidian/src",
    allow: (pkg) =>
      ["@core/domain", "@core/vault", "@core/views", "obsidian", "react", "react-dom", "cn"].includes(pkg),
    why: "the plugin runs on phones too: no node modules, and files only through Obsidian",
  },
  "@app/vault-server": {
    dir: "apps/vault-server/src",
    allow: (pkg) => ["@core/vault", "@modelcontextprotocol/server", "zod"].includes(pkg) || node(pkg),
    why: "the assistant server is a thin door to @core/vault: every rule about writes lives there",
  },
  "@app/vault-site": {
    dir: "apps/vault-site/src",
    allow: (pkg) => !["obsidian", "sharp", "@modelcontextprotocol/server"].includes(pkg),
    why: "the public site is made from markdown; photos are resized in scripts/, outside the page's code",
  },
};

describe.each(Object.entries(rules))("%s imports", (_name, rule) => {
  it(rule.why, () => {
    const violations = walk(rule.dir).flatMap((file) =>
      importsOf(file)
        .filter((spec) => !rule.allow(packageOf(spec), spec))
        .map((spec) => `${file} → ${spec}`),
    );
    expect(violations).toEqual([]);
  });
});

describe("zod", () => {
  // Whether any of it reaches a reader's browser is measured on the built site, in apps/vault-site.
  it("is imported as a namespace, so its translations are left out of the bundles", () => {
    const files = ["packages", "apps"].flatMap((d) => walk(d));
    expect(files.filter((f) => /import (?!type\b|\* as )[^;]*from "zod"/.test(read(f)))).toEqual([]);
  });
});

describe("relative imports", () => {
  // `../../vault/src/x.ts` compiles but bypasses every package-level rule above.
  const roots = ["packages", "apps", "tooling"]
    .flatMap((group) => readdirSync(join(ROOT, group)).map((name) => `${group}/${name}`))
    .filter((dir) => existsSync(join(ROOT, dir, "package.json")));

  it("every package has import rules above", () => {
    const ruled = Object.values(rules).map((r) => r.dir.replace("/src", ""));
    expect(roots.filter((r) => !r.startsWith("tooling/")).sort()).toEqual(ruled.sort());
  });

  it.each(roots)("never leave %s", (root) => {
    const escapes = walk(root).flatMap((file) =>
      relativeImportsOf(file)
        .filter((target) => !target.startsWith(`${root}/`))
        .map((target) => `${file} → ${target}`),
    );
    expect(escapes).toEqual([]);
  });
});
