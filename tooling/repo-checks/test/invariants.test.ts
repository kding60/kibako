// Rules about writes, the network and dependencies that a grep can decide.
import { describe, expect, it } from "vitest";
import { code, importsOf, packageOf, read, trackedFiles, walk } from "../src/files.ts";

const grep = (files: string[], re: RegExp) => files.filter((f) => re.test(code(f)));

describe("assistant writes", () => {
  it("the servers change notes only through VaultLibrary: the write itself is one adapter per place", () => {
    const writes =
      /\b(writeFile|appendFile|rm|unlink|rename|cp|copyFile|truncate|createWriteStream)(Sync)?\(|\bfiles\.write\(/;
    expect(grep(walk("apps/vault-server/src"), writes).filter((f) => !f.endsWith("/disk.ts"))).toEqual([]);
  });
});

describe("network", () => {
  const RAW = new Set([
    "node:http",
    "node:https",
    "node:http2",
    "node:net",
    "node:tls",
    "node:dgram",
    "undici",
  ]);

  it("only the hosted server listens, and only its GitHub store asks: notes never leave otherwise", () => {
    const files = [
      ...walk("packages/domain/src"),
      ...walk("packages/vault/src"),
      ...walk("packages/vault/cli"),
      ...walk("packages/views/src"),
      ...walk("apps/obsidian/src"),
      ...walk("apps/vault-site/src"),
      ...walk("apps/vault-server/src"),
    ];
    const speaks = files.filter(
      (f) =>
        importsOf(f).some((s) => RAW.has(packageOf(s))) ||
        /(?<![\w$.-])fetch\b(?!\??:)|\b((?:globalThis|window)\.fetch|XMLHttpRequest|requestUrl|sendBeacon|WebSocket|EventSource)\b/.test(
          code(f),
        ),
    );
    expect(speaks).toEqual(["apps/vault-server/src/github.ts", "apps/vault-server/src/node.ts"]);
  });
});

describe("dependencies", () => {
  type Pkg = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const packages = trackedFiles().filter((f) => f.endsWith("package.json"));
  const rangeOf = (file: string, dep: string) => {
    const pkg = JSON.parse(read(file)) as Pkg;
    return pkg.dependencies?.[dep] ?? pkg.devDependencies?.[dep];
  };

  it("sharp (a native module) belongs to the site's build alone", () => {
    expect(packages.filter((p) => rangeOf(p, "sharp"))).toEqual(["apps/vault-site/package.json"]);
  });

  it("TypeScript stays on 5.x: the checks here use its JS API, which TS 7 does not ship", () => {
    expect(
      packages.filter((p) => {
        const range = rangeOf(p, "typescript");
        return range !== undefined && !/^[~^]?5\./.test(range);
      }),
    ).toEqual([]);
  });
});
