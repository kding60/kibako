// Invariants that used to live only in the (retired) specs 02/03/07/08 as prose.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { importsOf, read, stripComments, walk } from "../src/files.ts";

const grep = (files: string[], re: RegExp) => files.filter((f) => re.test(stripComments(read(f))));
const domainSrc = walk("packages/domain/src").filter((f) => !f.includes("/src/testing/"));

describe("write path (spec 03)", () => {
  it("record/revision/pending rows are written only in services/writes.ts (revision + searchText + actor rules)", () => {
    const writes = /\b(records|revisions|pending)\.(insert|update)\(/;
    expect(grep(domainSrc, writes).filter((f) => !f.endsWith("services/writes.ts"))).toEqual([]);
  });

  it('privileged branches use isUser(actor), never kind === "agent" (unknown actor kinds get agent behaviour)', () => {
    expect(grep(domainSrc, /\.kind\s*[!=]==\s*["']agent["']/)).toEqual([]);
  });

  it("PendingService.resolve is reachable only from the app-only resolve_pending MCP tool", () => {
    const web = walk("apps/web").filter((f) => !/\/(test|e2e)\//.test(f));
    expect(grep(web, /\bpending\.resolve\(/)).toEqual(["apps/web/lib/mcp/tools.ts"]);
  });
});

describe("network (spec 08: SSRF-hardened fetcher only)", () => {
  const RAW_NET = new Set(["node:http", "node:https", "node:net", "node:dns", "node:dns/promises", "undici"]);
  const LINK_FETCH = /^packages\/media\/src\/link-fetch\//;

  it("raw socket/HTTP modules are imported only by packages/media/src/link-fetch", () => {
    const code = [
      ...walk("packages/domain/src"),
      ...walk("packages/db/src"),
      ...walk("packages/media/src"),
      ...walk("packages/packs/src"),
      ...walk("apps/web/lib"),
      ...walk("apps/web/app"),
    ];
    const offenders = code
      .filter((f) => !LINK_FETCH.test(f))
      .flatMap((f) =>
        importsOf(f)
          .filter((s) => RAW_NET.has(s))
          .map((s) => `${f} → ${s}`),
      );
    expect(offenders).toEqual([]);
  });

  it("server code calls fetch() only in the vetted places", () => {
    const code = [...walk("packages/domain/src"), ...walk("packages/db/src"), ...walk("apps/web/lib/server")];
    const allowed = [/r2-store\.ts$/];
    expect(grep(code, /(?<![.\w])fetch\(/).filter((f) => !allowed.some((a) => a.test(f)))).toEqual([]);
  });
});

describe("migrations (spec 02 §5): append-only", () => {
  // Shipped migrations are never edited or regenerated: add a new numbered file instead.
  const SHIPPED: Record<string, string> = {
    "0000_init.sql": "34d9f1db501523f7931812b0571f14bd789dc4104d55ad964fed7aff381c8e99",
    "0001_rls.sql": "98ca6a86905284de0a3dff15ee2afe37439319af32747cd9c0024d4a89f241e4",
    "0002_integrity.sql": "0a51ca27bc1a0b9f06f2c5ade78c1c607fc69e35d58e5bd3fe876b09605f88cd",
    "0003_privileges.sql": "e76881abcc3e334ffc0dce82340ca41142c7321db868c810139b154d55f4bd83",
    "0004_user_settings.sql": "467d89b9152cf9c15d9cfbb43adcb1cc4ef9ec1b7323ec2e28f79b283929790b",
    "0005_media.sql": "5e9311d9e4ab8561b598c1f95d1cb36d2a128873fdad5e1dcf9429a69055be44",
    "0006_link_previews.sql": "20e75dc19ab0568927fa641937f345359c42cfe6387a88fef93bda572465ced0",
    "0007_demo_sessions.sql": "03ec0bdb633a38057478a0edc78a38ac83ab8bc5de723d022030cede2405bbaf",
  };
  it.each(Object.entries(SHIPPED))("%s is unchanged", (name, sha) => {
    const hash = createHash("sha256")
      .update(read(`packages/db/migrations/${name}`))
      .digest("hex");
    expect(hash).toBe(sha);
  });
});

describe("third-party deps stay in their adapter package", () => {
  it.each([
    ["sharp", "packages/media"],
    ["aws4fetch", "packages/media"],
    ["parse5", "packages/media"],
    ["drizzle-orm", "packages/db"],
  ])("%s is a runtime dependency only of %s", (dep, owner) => {
    const owners = ["apps/web", "packages/domain", "packages/packs", "packages/db", "packages/media"].filter(
      (p) => {
        const pkg = JSON.parse(read(`${p}/package.json`)) as { dependencies?: Record<string, string> };
        return dep in (pkg.dependencies ?? {});
      },
    );
    expect(owners.filter((o) => o !== owner)).toEqual([]);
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
