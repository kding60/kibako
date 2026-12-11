// LocalMediaStore and R2MediaStore (mocked fetch, independently re-computed SigV4) — spec 07 §8.
import { createHash, createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AwsClient } from "aws4fetch";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BLOB_CACHE_MAX_AGE_SECONDS,
  LocalMediaStore,
  R2_OBJECT_CACHE_CONTROL,
  R2MediaStore,
  type VercelBlobClient,
  VercelBlobMediaStore,
} from "../src/index.ts";

const KEY = "u/user-1/0a1b2c3d-0000-4000-8000-00000000abcd/m.webp";

describe("LocalMediaStore", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "local-store-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("puts, gets and deletes (idempotently); has no direct URL", async () => {
    const store = new LocalMediaStore(dir);
    await store.put(KEY, new Uint8Array([1, 2, 3]), "image/webp");
    expect(await store.get(KEY)).toEqual({ bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp" });
    expect(await store.signedGetUrl()).toBeNull();
    await store.delete(KEY);
    await store.delete(KEY);
    expect(await store.get(KEY)).toBeNull();
  });

  it("refuses keys it did not generate, including path traversal", async () => {
    const store = new LocalMediaStore(dir);
    for (const bad of [
      "../etc/passwd",
      "u/user-1/../../x/s.webp",
      "/abs/s.webp",
      "u/a b/x/s.webp",
      "u/x/y.png",
    ]) {
      await expect(store.put(bad, new Uint8Array([1]), "image/webp")).rejects.toThrow(/Refusing/);
      await expect(store.get(bad)).rejects.toThrow(/Refusing/);
    }
  });
});

// ---- An independent SigV4 implementation (AWS docs, "Signature Version 4 signing process"). ----
const sha256hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const enc = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function signingKey(secret: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), service), "aws4_request");
}

/** Expected X-Amz-Signature of a presigned GET (UNSIGNED-PAYLOAD, only `host` signed). */
function expectedPresignSignature(url: URL, secret: string): string {
  const params = [...url.searchParams.entries()].filter(([k]) => k !== "X-Amz-Signature");
  const query = params
    .map(([k, v]) => [enc(k), enc(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const amzDate = url.searchParams.get("X-Amz-Date") ?? "";
  const scope = (url.searchParams.get("X-Amz-Credential") ?? "").split("/").slice(1).join("/");
  const canonical = ["GET", url.pathname, query, `host:${url.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canonical)].join("\n");
  const [date, region, service] = scope.split("/");
  return createHmac("sha256", signingKey(secret, date ?? "", region ?? "", service ?? ""))
    .update(toSign)
    .digest("hex");
}

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const ACCESS = "AKIDEXAMPLE1234567890";
const SECRET = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEYsecret";

function r2(fetchImpl: typeof fetch, now = Date.parse("2026-03-01T10:20:00Z")) {
  return new R2MediaStore({
    accountId: ACCOUNT,
    accessKeyId: ACCESS,
    secretAccessKey: SECRET,
    bucket: "brain-media",
    fetch: fetchImpl,
    now: () => now,
  });
}

function recorder(status = 200, body: BodyInit | null = null) {
  const seen: Request[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(input instanceof Request ? input : new Request(input, init));
    return new Response(body, { status });
  }) as typeof fetch;
  return { seen, fetchImpl };
}

describe("R2MediaStore", () => {
  it("aws4fetch reproduces AWS's documented presigned-URL example (sanity check of the signer)", async () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const client = new AwsClient({
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      service: "s3",
      region: "us-east-1",
    });
    const signed = await client.sign(
      new Request("https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Expires=86400"),
      { aws: { signQuery: true, datetime: "20130524T000000Z" } },
    );
    expect(new URL(signed.url).searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("PUT: virtual-hosted URL, SigV4 for s3/auto, signed payload hash, content and cache headers", async () => {
    const { seen, fetchImpl } = recorder();
    const body = new Uint8Array([9, 8, 7, 6]);
    await r2(fetchImpl).put(KEY, body, "image/webp");
    const req = seen[0];
    if (!req) throw new Error("no request");
    expect(req.method).toBe("PUT");
    expect(req.url).toBe(`https://brain-media.${ACCOUNT}.r2.cloudflarestorage.com/${KEY}`);
    expect(req.headers.get("content-type")).toBe("image/webp");
    expect(req.headers.get("cache-control")).toBe(R2_OBJECT_CACHE_CONTROL);
    expect(req.headers.get("x-amz-content-sha256")).toBe(sha256hex(body));
    const auth = req.headers.get("authorization") ?? "";
    expect(auth).toMatch(
      new RegExp(
        `^AWS4-HMAC-SHA256 Credential=${ACCESS}/20\\d{6}/auto/s3/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$`,
      ),
    );
    const signedHeaders = /SignedHeaders=([^,]+)/.exec(auth)?.[1]?.split(";") ?? [];
    expect(signedHeaders).toEqual(
      expect.arrayContaining(["host", "x-amz-content-sha256", "x-amz-date", "cache-control"]),
    );
    expect(new Uint8Array(await req.arrayBuffer())).toEqual(body);
    // The secret never appears anywhere in the request.
    expect(JSON.stringify([...req.headers]) + req.url).not.toContain(SECRET);
  });

  it("PUT failure throws with the status only", async () => {
    const { fetchImpl } = recorder(403, "<Error><Code>SignatureDoesNotMatch</Code></Error>");
    await expect(r2(fetchImpl).put(KEY, new Uint8Array([1]), "image/webp")).rejects.toThrow(
      /^R2 PUT failed with HTTP 403$/,
    );
  });

  it("presigned GET: correct SigV4 query signature, stable within a window, new in the next", async () => {
    const { fetchImpl } = recorder();
    const at = Date.parse("2026-03-01T10:20:00Z");
    const a = await r2(fetchImpl, at).signedGetUrl(KEY, 3600);
    const url = new URL(a.url);
    expect(url.origin).toBe(`https://brain-media.${ACCOUNT}.r2.cloudflarestorage.com`);
    expect(url.pathname).toBe(`/${KEY}`);
    expect(url.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(url.searchParams.get("X-Amz-Credential")).toBe(`${ACCESS}/20260301/auto/s3/aws4_request`);
    expect(url.searchParams.get("X-Amz-Date")).toBe("20260301T100000Z"); // rounded to the 30-min window
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(url.searchParams.get("X-Amz-Signature")).toBe(expectedPresignSignature(url, SECRET));
    expect(a.expiresAt.toISOString()).toBe("2026-03-01T11:00:00.000Z");
    // Same window → same URL (browser cache key); next window → a new one.
    expect((await r2(fetchImpl, at + 9 * 60_000).signedGetUrl(KEY, 3600)).url).toBe(a.url);
    const b = await r2(fetchImpl, at + 10 * 60_000).signedGetUrl(KEY, 3600);
    expect(b.url).not.toBe(a.url);
    expect(new URL(b.url).searchParams.get("X-Amz-Date")).toBe("20260301T103000Z");
    // No network call for presigning.
  });

  it("DELETE tolerates a missing object; other failures throw; GET 404 is null", async () => {
    await r2(recorder(204).fetchImpl).delete(KEY);
    await r2(recorder(404).fetchImpl).delete(KEY);
    await expect(r2(recorder(500).fetchImpl).delete(KEY)).rejects.toThrow(/HTTP 500/);
    expect(await r2(recorder(404).fetchImpl).get(KEY)).toBeNull();
    const got = await r2(recorder(200, new Uint8Array([5, 6])).fetchImpl).get(KEY);
    expect(got?.bytes).toEqual(new Uint8Array([5, 6]));
  });

  it("refuses keys it did not generate", async () => {
    const store = r2(recorder().fetchImpl);
    await expect(store.signedGetUrl("../x", 60)).rejects.toThrow(/Refusing/);
  });
});

// Live round trip, only when real credentials are present (never in CI by default).
const live = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"].every(
  (k) => process.env[k],
);
describe.skipIf(!live)("R2MediaStore against real R2", () => {
  it("put → presigned GET → delete", async () => {
    const store = new R2MediaStore({
      accountId: process.env.R2_ACCOUNT_ID ?? "",
      accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
      bucket: process.env.R2_BUCKET ?? "",
    });
    const key = `u/live-test/${crypto.randomUUID()}/s.webp`;
    await store.put(key, new Uint8Array([1, 2, 3]), "image/webp");
    const { url } = await store.signedGetUrl(key, 600);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(R2_OBJECT_CACHE_CONTROL);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
  });
});

describe("VercelBlobMediaStore", () => {
  function fakeClient() {
    const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
    const calls: { op: string; pathname: string; options?: unknown }[] = [];
    const client = {
      put: async (pathname: string, body: unknown, options: { contentType?: string }) => {
        calls.push({ op: "put", pathname, options });
        objects.set(pathname, {
          bytes: new Uint8Array(body as Buffer),
          contentType: options.contentType ?? "application/octet-stream",
        });
        return { pathname, url: "", downloadUrl: "", contentType: "", contentDisposition: "", etag: "" };
      },
      get: async (pathname: string, options: unknown) => {
        calls.push({ op: "get", pathname, options });
        const o = objects.get(pathname);
        if (!o) return null;
        return {
          statusCode: 200,
          stream: new Response(new Uint8Array(o.bytes)).body,
          headers: new Headers(),
          blob: { contentType: o.contentType },
        };
      },
      del: async (pathname: string | string[]) => {
        calls.push({ op: "del", pathname: String(pathname) });
        objects.delete(String(pathname));
      },
    };
    return { client: client as unknown as VercelBlobClient, calls };
  }

  it("puts privately without a random suffix, gets the bytes back, deletes idempotently; no direct URL", async () => {
    const { client, calls } = fakeClient();
    const store = new VercelBlobMediaStore(client);
    await store.put(KEY, new Uint8Array([1, 2, 3]), "image/webp");
    expect(calls[0]).toMatchObject({
      op: "put",
      pathname: KEY,
      options: {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "image/webp",
        cacheControlMaxAge: BLOB_CACHE_MAX_AGE_SECONDS,
      },
    });
    expect(await store.get(KEY)).toEqual({ bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp" });
    expect(calls[1]).toMatchObject({ op: "get", options: { access: "private" } });
    expect(await store.signedGetUrl()).toBeNull();
    await store.delete(KEY);
    await store.delete(KEY);
    expect(await store.get(KEY)).toBeNull();
  });

  it("refuses keys it did not generate", async () => {
    const { client, calls } = fakeClient();
    const store = new VercelBlobMediaStore(client);
    await expect(store.put("../x/s.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow(/Refusing/);
    await expect(store.get("u/x/y.png")).rejects.toThrow(/Refusing/);
    await expect(store.delete("/abs/s.webp")).rejects.toThrow(/Refusing/);
    expect(calls).toEqual([]);
  });

  it("reports an SDK failure by error class only, never its message", async () => {
    const { client } = fakeClient();
    const secretLeak = new Error("token vercel_blob_rw_SECRET rejected");
    secretLeak.name = "BlobAccessError";
    client.put = (async () => {
      throw secretLeak;
    }) as unknown as VercelBlobClient["put"];
    const store = new VercelBlobMediaStore(client);
    const error = await store.put(KEY, new Uint8Array([1]), "image/webp").catch((e: Error) => e);
    expect(String(error)).toContain("BlobAccessError");
    expect(String(error)).not.toContain("SECRET");
  });
});
