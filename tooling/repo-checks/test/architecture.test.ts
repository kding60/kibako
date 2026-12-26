// Dependency direction: vault/view ← vault, views ← the plugin and the assistant server.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importsOf, packageOf, ROOT, read, relativeImportsOf, walk } from "../src/files.ts";

type Rule = { dir: string; allow: (pkg: string, spec: string) => boolean; why: string };

const node = (pkg: string) => pkg.startsWith("node:");

const rules: Record<string, Rule> = {
  "@core/vault": {
    dir: "packages/vault/src",
    allow: (pkg) => ["zod", "yaml"].includes(pkg),
    why: "vault turns text into records: no files, Obsidian or UI (cli/ reads the disk)",
  },
  "@core/views": {
    dir: "packages/views/src",
    allow: (pkg, spec) => spec === "@core/vault/view" || ["react", "cn", "lucide-react"].includes(pkg),
    why: "the views get plain data and a ViewHost: never the notes, Obsidian or the page around them",
  },
  "@app/obsidian": {
    dir: "apps/obsidian/src",
    // Obsidian hands a plugin its own CodeMirror, on phones too: the build leaves it out.
    allow: (pkg) =>
      ["@core/vault", "@core/views", "obsidian", "react", "react-dom", "cn"].includes(pkg) ||
      pkg.startsWith("@codemirror/"),
    why: "the plugin runs on phones too: no node modules, and files only through Obsidian",
  },
  "@app/vault-server": {
    dir: "apps/vault-server/src",
    allow: (pkg) => ["@core/vault", "@modelcontextprotocol/server", "zod"].includes(pkg) || node(pkg),
    why: "the assistant server is a thin door to @core/vault: every rule about writes lives there",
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

describe("@core/vault/view", () => {
  it("imports nothing from outside its folder: the views draw without the code that reads notes", () => {
    const dir = "packages/vault/src/view";
    const outside = walk(dir).flatMap((file) =>
      [...importsOf(file), ...relativeImportsOf(file).filter((target) => !target.startsWith(`${dir}/`))].map(
        (target) => `${file} → ${target}`,
      ),
    );
    expect(outside).toEqual([]);
  });
});

describe("zod", () => {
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
