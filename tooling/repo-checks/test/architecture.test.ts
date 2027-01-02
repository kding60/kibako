// Dependency direction: vault/view ← vault, views ← the plugin and the assistant server.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { code, importsOf, packageOf, ROOT, read, relativeImportsOf, walk } from "../src/files.ts";

type Rule = { dir: string; allow: (pkg: string, spec: string) => boolean; except?: string; why: string };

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
    // Kibako AI is the exception, checked below.
    except: "apps/obsidian/src/ask/claude.ts",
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
        .filter(
          (spec) => !rule.allow(packageOf(spec), spec) && !(file === rule.except && node(packageOf(spec))),
        )
        .map((spec) => `${file} → ${spec}`),
    );
    expect(violations).toEqual([]);
  });
});

describe("programs on the person's computer", () => {
  const RUNNER = "apps/obsidian/src/ask/claude.ts";
  const named = (f: string) => /["']node:|\brequire\(|\bprocess\./.test(code(f));

  it("only Kibako AI's runner asks for Node", () => {
    expect(walk("apps/obsidian/src").filter(named)).toEqual([RUNNER]);
  });

  it("it does so when a chat starts: a phone loads the plugin too, and has no Node", () => {
    // Types are gone from what is built.
    const text = code(RUNNER);
    expect(text).not.toMatch(/^import (?!type\b)[^;]*["']node:/m);
    expect(text).not.toMatch(/^(?:const|let|var)\b.*\brequire\(/m);
    expect(read("apps/obsidian/src/main.ts")).toContain("if (Platform.isDesktopApp) this.addAsk(host);");
  });

  it("the assistant there gets Kibako's own tools, and the web and subagents only where they are turned on", () => {
    const text = code(RUNNER);
    for (const said of [
      '"--restricted"',
      '["--tools", [...(powers.web ? WEB : []), ...(powers.subagents ? ["Agent"] : [])].join(",")]',
      'const WEB = ["WebSearch", "WebFetch"];',
      "NO_POWERS: Powers = { web: false, subagents: false }",
      '"--strict-mcp-config"',
      // Each page is asked for.
      '...(powers.web ? ["WebSearch"] : [])',
      // Without its own, Claude Code adds the last commits and the git user's name to it.
      '["--system-prompt", instructions]',
      // Or it reads any file that a note names with an @.
      'CLAUDE_CODE_DISABLE_ATTACHMENTS: "1"',
    ])
      expect(text).toContain(said);
    expect(text).not.toMatch(/dangerously|bypassPermissions/i);
  });
});

describe("changes without asking", () => {
  it("are off until the person turns them on, in the plugin and on a server", () => {
    expect(read("apps/obsidian/src/main.ts")).toContain("askDirect: false");
    expect(read("apps/vault-server/src/node.ts")).toContain(
      'KIBAKO_DIRECT: z.enum(["on", "off"]).default("off")',
    );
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
