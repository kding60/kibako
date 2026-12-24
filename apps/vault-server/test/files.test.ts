import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StaleFileError } from "@core/vault";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { diskFiles } from "../src/disk.ts";
import { gitHubFiles } from "../src/github.ts";

const sha = (n: number) => n.toString(16).padStart(40, "0");

/** The three GitHub calls the adapter makes, over an in-memory repository. */
function fakeGitHub(repo: Map<string, { sha: string; text: string }>) {
  const calls: string[] = [];
  let version = 1;
  let next = 100;
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer t0ken");
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname.includes("/git/trees/")) {
      if (headers.get("if-none-match") === `"${version}"`) return new Response(null, { status: 304 });
      const tree = [...repo].map(([path, f]) => ({ path, type: "blob", sha: f.sha }));
      return Response.json({ truncated: false, tree }, { headers: { etag: `"${version}"` } });
    }
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    if (url.pathname === "/graphql") {
      const repository: Record<string, unknown> = {};
      for (const [, alias = "", id] of (body.query ?? "").matchAll(/(b\d+): object\(oid: "(\w+)"\)/g)) {
        const file = [...repo.values()].find((f) => f.sha === id);
        repository[alias] = { text: file?.text ?? null, isTruncated: false };
      }
      return Response.json({ data: { repository } });
    }
    const path = decodeURIComponent(url.pathname.split("/contents/")[1] ?? "");
    const there = repo.get(path);
    if (there && body.sha === undefined) return new Response("{}", { status: 422 });
    if (body.sha !== undefined && there?.sha !== body.sha) return new Response("{}", { status: 409 });
    next += 1;
    version += 1;
    repo.set(path, { sha: sha(next), text: Buffer.from(body.content ?? "", "base64").toString("utf8") });
    return Response.json({});
  };
  return { fake, calls };
}

describe("a GitHub repository", () => {
  it("reads each text once, skips hidden folders and writes one commit per change", async () => {
    const repo = new Map([
      ["a.md", { sha: sha(1), text: "a" }],
      ["deep/é b.md", { sha: sha(2), text: "b" }],
      [".obsidian/x.md", { sha: sha(3), text: "x" }],
      ["pic.jpg", { sha: sha(4), text: "" }],
    ]);
    const { fake, calls } = fakeGitHub(repo);
    const files = gitHubFiles({ repo: "me/vault", token: "t0ken", fetch: fake });
    const first = await files.read();
    expect([...first.notes]).toEqual([
      ["a.md", "a"],
      ["deep/é b.md", "b"],
    ]);
    expect(first.others).toEqual(["pic.jpg"]);
    await files.read();
    expect(calls.filter((c) => c.includes("graphql"))).toHaveLength(1);

    await files.write({ path: "deep/é b.md", text: "B", previous: "b", message: "m" });
    expect((await files.read()).notes.get("deep/é b.md")).toBe("B");
  });

  it("says so when GitHub leaves files out of its list, rather than losing notes", async () => {
    const files = gitHubFiles({
      repo: "me/vault",
      token: "t0ken",
      fetch: async () => Response.json({ truncated: true, tree: [] }),
    });
    await expect(files.read()).rejects.toThrow(/too many files/);
  });

  it("refuses to overwrite a newer version or an existing file", async () => {
    const repo = new Map([["a.md", { sha: sha(1), text: "a" }]]);
    const files = gitHubFiles({ repo: "me/vault", token: "t0ken", fetch: fakeGitHub(repo).fake });
    await files.read();
    repo.set("a.md", { sha: sha(9), text: "edited in Obsidian" });
    await expect(files.write({ path: "a.md", text: "z", previous: "a", message: "m" })).rejects.toThrow(
      StaleFileError,
    );
    await expect(files.write({ path: "a.md", text: "z", previous: null, message: "m" })).rejects.toThrow(
      StaleFileError,
    );
    expect(repo.get("a.md")?.text).toBe("edited in Obsidian");
  });
});

describe("a folder", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "kibako-disk-"));
    mkdirSync(join(root, ".obsidian"));
    writeFileSync(join(root, ".obsidian/x.md"), "x");
    writeFileSync(join(root, "a.md"), "a");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads notes, without hidden folders or links out of the vault", async () => {
    symlinkSync("/etc/hosts", join(root, "hosts.md"));
    expect([...(await diskFiles(root).read()).notes.keys()]).toEqual(["a.md"]);
  });

  it("never saves through a link to another folder", async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "kibako-else-"));
    symlinkSync(elsewhere, join(root, "cooking"));
    const file = { path: "cooking/new/b.md", text: "b", previous: null, message: "" };
    await expect(diskFiles(root).write(file)).rejects.toThrow(/outside the vault/);
    expect(readdirSync(elsewhere)).toEqual([]);
    rmSync(elsewhere, { recursive: true });
  });

  it("leaves out a note that is not UTF-8, so its letters are never spoiled", async () => {
    writeFileSync(join(root, "old.md"), Buffer.from("caf\xe9", "latin1"));
    expect([...(await diskFiles(root).read()).notes.keys()]).toEqual(["a.md"]);
  });

  it("writes only over the version it read", async () => {
    const files = diskFiles(root);
    await files.write({ path: "new/b.md", text: "b", previous: null, message: "" });
    expect(readFileSync(join(root, "new/b.md"), "utf8")).toBe("b");
    await expect(files.write({ path: "a.md", text: "z", previous: "old", message: "" })).rejects.toThrow(
      StaleFileError,
    );
    await expect(files.write({ path: "a.md", text: "z", previous: null, message: "" })).rejects.toThrow(
      StaleFileError,
    );
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("a");
  });
});
