// The vault as a GitHub repository. Every write is one commit, so git holds the history, and a write
// names the version it replaces, so it never overwrites something newer.
import { StaleFileError, type VaultFiles } from "@core/vault";
import * as z from "zod";

const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.string(), sha: z.string().regex(/^[0-9a-f]{40,64}$/) })),
});
const blobsSchema = z.object({
  data: z.object({
    repository: z.record(
      z.string(),
      z.object({ text: z.string().nullable(), isTruncated: z.boolean() }).nullable(),
    ),
  }),
});

const BATCH = 50;
const hidden = (path: string) => path.split("/").some((p) => p.startsWith(".") || p === "node_modules");

export interface GitHubOptions {
  /** owner/name */
  repo: string;
  token: string;
  /** Default: the repository's own default branch. */
  branch?: string;
  fetch?: typeof fetch;
}

export function gitHubFiles(options: GitHubOptions): VaultFiles {
  const request = options.fetch ?? fetch;
  const [owner = "", name = ""] = options.repo.split("/");
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const headers = {
    Authorization: `Bearer ${options.token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "kibako-vault-server",
  };
  /** Texts by content hash: a hash's text never changes. */
  const texts = new Map<string, string>();
  let listing: { etag: string | null; files: Map<string, string> } | null = null;

  const failure = (what: string, res: Response) => new Error(`GitHub: ${what} failed with ${res.status}`);

  async function list(): Promise<Map<string, string>> {
    const res = await request(
      `${base}/git/trees/${encodeURIComponent(options.branch ?? "HEAD")}?recursive=1`,
      {
        headers: { ...headers, ...(listing?.etag ? { "If-None-Match": listing.etag } : {}) },
      },
    );
    if (res.status === 304 && listing) return listing.files;
    if (!res.ok) throw failure("listing files", res);
    const { tree, truncated } = treeSchema.parse(await res.json());
    if (truncated) throw new Error("GitHub: the repository has too many files to list");
    const files = new Map(
      tree.filter((e) => e.type === "blob" && !hidden(e.path)).map((e) => [e.path, e.sha]),
    );
    listing = { etag: res.headers.get("etag"), files };
    return files;
  }

  async function load(shas: string[]): Promise<void> {
    const fields = shas.map((sha, i) => `b${i}: object(oid: "${sha}") { ... on Blob { text isTruncated } }`);
    const res = await request("https://api.github.com/graphql", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(" ")} } }`,
        variables: { owner, name },
      }),
    });
    if (!res.ok) throw failure("reading notes", res);
    const { repository } = blobsSchema.parse(await res.json()).data;
    shas.forEach((sha, i) => {
      const blob = repository[`b${i}`];
      // A text too long to be a note, or not text at all: known, and never served half.
      texts.set(sha, blob && !blob.isTruncated ? (blob.text ?? "") : "");
    });
  }

  return {
    async read() {
      const files = await list();
      const notes = [...files].filter(([path]) => path.endsWith(".md"));
      const current = new Set(notes.map(([, sha]) => sha));
      for (const sha of texts.keys()) if (!current.has(sha)) texts.delete(sha);
      const missing = [...current].filter((sha) => !texts.has(sha));
      const batches: Promise<void>[] = [];
      for (let i = 0; i < missing.length; i += BATCH) batches.push(load(missing.slice(i, i + BATCH)));
      await Promise.all(batches);
      return {
        notes: new Map(notes.map(([path, sha]) => [path, texts.get(sha) ?? ""])),
        others: [...files.keys()].filter((path) => !path.endsWith(".md")),
      };
    },
    async write({ path, text, previous, message }) {
      const sha = previous === null ? undefined : listing?.files.get(path);
      if (previous !== null && (sha === undefined || texts.get(sha) !== previous)) throw new StaleFileError();
      const res = await request(`${base}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          content: Buffer.from(text, "utf8").toString("base64"),
          ...(sha ? { sha } : {}),
          ...(options.branch ? { branch: options.branch } : {}),
        }),
      });
      listing = null;
      // 409: the branch or file moved on; 422: a new file's path is taken.
      if (res.status === 409 || res.status === 422) throw new StaleFileError();
      if (!res.ok) throw failure("saving", res);
    },
  };
}
