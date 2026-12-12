// Invariants that used to live only in the (retired) specs 02/03/07/08 as prose.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { code, importsOf, packageOf, read, walk } from "../src/files.ts";

const grep = (files: string[], re: RegExp) => files.filter((f) => re.test(code(f)));
const domainSrc = walk("packages/domain/src").filter((f) => !f.includes("/src/testing/"));

describe("write path (spec 03)", () => {
  it("records and revisions are inserted/updated, and pending changes inserted, only in services/writes.ts", () => {
    // writes.ts owns the revision, searchText and actor rules. (Pending *resolution* lives in PendingService.)
    const writes = /\b(records|revisions)\.(insert|update)\(|\bpending\.insert\(/;
    expect(grep(domainSrc, writes).filter((f) => !f.endsWith("services/writes.ts"))).toEqual([]);
  });

  it('privileged branches use isUser(actor), never compare kind to "agent" (unknown actor kinds get agent behaviour)', () => {
    expect(
      grep(
        domainSrc,
        /\.kind\s*[!=]==?\s*["']agent["']|["']agent["']\s*[!=]==?\s*\w+\.kind|case\s+["']agent["']\s*:/,
      ),
    ).toEqual([]);
  });

  it("PendingService.resolve is reachable only from the app-only resolve_pending MCP tool", () => {
    const web = walk("apps/web").filter((f) => !/\/(test|e2e)\//.test(f));
    expect(grep(web, /\bpending\.resolve\(/)).toEqual(["apps/web/lib/mcp/tools.ts"]);
  });
});

describe("network (spec 08: SSRF-hardened fetcher only)", () => {
  const RAW_NET = new Set([
    "node:http",
    "node:https",
    "node:http2",
    "node:net",
    "node:tls",
    "node:dns",
    "node:dgram",
    "undici",
  ]);
  const LINK_FETCH = /^packages\/media\/src\/link-fetch\//;
  const server = [
    ...walk("packages/domain/src"),
    ...walk("packages/db/src"),
    ...walk("packages/media/src"),
    ...walk("packages/packs/src"),
    ...walk("apps/web/lib"),
    ...walk("apps/web/app"),
  ];

  it("raw socket/HTTP modules (with or without node:) are imported only by packages/media/src/link-fetch", () => {
    const offenders = server
      .filter((f) => !LINK_FETCH.test(f))
      .flatMap((f) =>
        importsOf(f)
          .filter((s) => RAW_NET.has(packageOf(s)))
          .map((s) => `${f} → ${s}`),
      );
    expect(offenders).toEqual([]);
  });

  it("fetch() is called only by the link fetcher, the cover finder, the R2 store (injected), the MCP client glue and browser code", () => {
    const allowed = [
      LINK_FETCH,
      // Covers (2026-12-11): fixed public API hosts only (Open Library, TVmaze), never a user's URL.
      /^packages\/media\/src\/covers\/finder\.ts$/,
      /^packages\/media\/src\/r2-store\.ts$/,
      /^apps\/web\/lib\/mcp\/http\.ts$/, // mcp.fetch(request): the SDK's handler, not an outbound call
      /^apps\/web\/lib\/media\/client\.ts$/, // browser upload to our own /api/media
    ];
    const calls = /(?<![\w$])(globalThis\.|window\.|self\.)?fetch\(/;
    expect(grep(server, calls).filter((f) => !allowed.some((a) => a.test(f)))).toEqual([]);
  });
});

describe("migrations (spec 02 §5): append-only", () => {
  // Shipped migrations are never edited or regenerated: add a new numbered file instead, and pin it
  // here once it has shipped. Every migration but the newest must be pinned.
  const SHIPPED: Record<string, string> = {
    "0000_init.sql": "34d9f1db501523f7931812b0571f14bd789dc4104d55ad964fed7aff381c8e99",
    "0001_rls.sql": "98ca6a86905284de0a3dff15ee2afe37439319af32747cd9c0024d4a89f241e4",
    "0002_integrity.sql": "0a51ca27bc1a0b9f06f2c5ade78c1c607fc69e35d58e5bd3fe876b09605f88cd",
    "0003_privileges.sql": "e76881abcc3e334ffc0dce82340ca41142c7321db868c810139b154d55f4bd83",
    "0004_user_settings.sql": "467d89b9152cf9c15d9cfbb43adcb1cc4ef9ec1b7323ec2e28f79b283929790b",
    "0005_media.sql": "5e9311d9e4ab8561b598c1f95d1cb36d2a128873fdad5e1dcf9429a69055be44",
    "0006_link_previews.sql": "20e75dc19ab0568927fa641937f345359c42cfe6387a88fef93bda572465ced0",
    "0007_demo_sessions.sql": "03ec0bdb633a38057478a0edc78a38ac83ab8bc5de723d022030cede2405bbaf",
    "0008_passkeys.sql": "235100e79e7cc647786533ea569de8e4f9ebe6a9050d4d1324c139a456310595",
    "0009_record_covers.sql": "2d4d4344e7c83ec97b73d8d4882e0863cf64d8a59649b54adc9ea8a3b449a214",
  };
  const all = walk("packages/db/migrations", /\.sql$/)
    .map((f) => f.split("/").pop() ?? f)
    .sort();

  it.each(Object.entries(SHIPPED))("%s is unchanged", (name, sha) => {
    const hash = createHash("sha256")
      .update(read(`packages/db/migrations/${name}`))
      .digest("hex");
    expect(hash).toBe(sha);
  });

  it("every migration except the newest is pinned", () => {
    expect(all.slice(0, -1).filter((n) => !(n in SHIPPED))).toEqual([]);
  });
});

describe("third-party deps stay in their adapter package", () => {
  const PKGS = ["apps/web", "packages/domain", "packages/packs", "packages/db", "packages/media"];
  type Pkg = Record<
    "dependencies" | "devDependencies" | "peerDependencies" | "optionalDependencies",
    Record<string, string> | undefined
  >;
  it.each([
    ["sharp", "packages/media"],
    ["aws4fetch", "packages/media"],
    ["parse5", "packages/media"],
    ["drizzle-orm", "packages/db"],
  ])("%s is a dependency (of any kind) only of %s", (dep, owner) => {
    const owners = PKGS.filter((p) => {
      const pkg = JSON.parse(read(`${p}/package.json`)) as Pkg;
      return [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies, pkg.optionalDependencies].some(
        (d) => d !== undefined && dep in d,
      );
    });
    expect(owners.filter((o) => o !== owner)).toEqual([]);
  });

  it("TypeScript stays on 5.x everywhere (TS 7 ships no JS API, which `next build` type-checking needs)", () => {
    const files = [
      "package.json",
      ...PKGS.map((p) => `${p}/package.json`),
      "tooling/repo-checks/package.json",
    ];
    const ranges = files.map((f) => {
      const pkg = JSON.parse(read(f)) as Pkg;
      return [f, pkg.devDependencies?.typescript ?? pkg.dependencies?.typescript] as const;
    });
    expect(ranges.filter(([, r]) => r !== undefined && !/^[~^]?5\./.test(r))).toEqual([]);
  });
});

describe("principals (spec 09 D4: write access comes from the session)", () => {
  // `Principal` is branded, so literals don't compile; these are the only places allowed to mint one.
  const MINTERS = [
    /^apps\/web\/lib\/server\/(principal|session|reads|mcp-route|container)\.ts$/,
    /^apps\/web\/app\/api\/cron\//,
    /^apps\/web\/(test|e2e)\//,
  ];
  it("principalFor / SYSTEM_PRINCIPAL / READ_ONLY_PRINCIPAL are used only where access is already resolved", () => {
    const offenders = grep(
      walk("apps/web"),
      /\b(principalFor|SYSTEM_PRINCIPAL|READ_ONLY_PRINCIPAL)\b/,
    ).filter((f) => !MINTERS.some((re) => re.test(f)));
    expect(offenders).toEqual([]);
  });
});
