// The SSRF-hardened fetcher (spec 08 §4) against a fake resolver and transport: no sockets, no network.
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkTarget,
  createDisabledLinkFetcher,
  createSafeLinkFetcher,
  decodeHtml,
  LINK_PREVIEW_USER_AGENT,
  nodeTransport,
  type ResolvedAddress,
  type TransportRequest,
  type TransportResponse,
} from "../../src/index.ts";

interface FakeReply {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array | (string | Uint8Array)[];
  /** Never ends the body (for timeouts). */
  stall?: boolean;
}

const PUBLIC: ResolvedAddress = { address: "93.184.216.34", family: 4 };

function setup(dns: Record<string, ResolvedAddress[]>, replies: Record<string, FakeReply>, timeoutMs = 300) {
  const requests: TransportRequest[] = [];
  const resolve = async (host: string) => {
    const hit = dns[host];
    if (!hit) throw new Error(`ENOTFOUND ${host}`);
    return hit;
  };
  const transport = async (req: TransportRequest): Promise<TransportResponse> => {
    requests.push(req);
    const reply = replies[req.url.toString()];
    if (!reply) throw new Error(`ECONNREFUSED ${req.address}`);
    const parts = reply.body === undefined ? [] : Array.isArray(reply.body) ? reply.body : [reply.body];
    async function* body() {
      for (const p of parts) yield typeof p === "string" ? new TextEncoder().encode(p) : p;
      if (reply?.stall)
        await new Promise((_, reject) =>
          req.signal.addEventListener("abort", () => reject(new Error("aborted"))),
        );
    }
    return {
      status: reply.status ?? 200,
      headers: reply.headers ?? {},
      body: body(),
      destroy: () => undefined,
    };
  };
  const fetcher = createSafeLinkFetcher({
    resolve,
    transport,
    timeoutMs,
    maxHtmlBytes: 1000,
    maxImageBytes: 2000,
  });
  return { fetcher, requests };
}

const html = { "content-type": "text/html; charset=utf-8" };

describe("happy path", () => {
  it("fetches a page, pinned to the vetted address, with generic headers only", async () => {
    const { fetcher, requests } = setup(
      { "recipes.example": [PUBLIC] },
      { "https://recipes.example/pad-thai": { headers: html, body: "<title>Pad Thai</title>" } },
    );
    const res = await fetcher.fetchPage("https://user:secret@recipes.example/pad-thai#step-2");
    expect(res).toEqual({
      ok: true,
      value: { finalUrl: "https://recipes.example/pad-thai", html: "<title>Pad Thai</title>" },
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.address).toBe(PUBLIC.address);
    expect(requests[0]?.url.username).toBe("");
    expect(requests[0]?.url.password).toBe("");
    const headers = Object.keys(requests[0]?.headers ?? {}).sort();
    expect(headers).toEqual(["accept", "accept-encoding", "accept-language", "user-agent"]);
    expect(requests[0]?.headers["user-agent"]).toBe(LINK_PREVIEW_USER_AGENT);
  });

  it("follows relative redirects up to 3 and reports the final URL", async () => {
    const { fetcher } = setup(
      { "a.example": [PUBLIC], "b.example": [PUBLIC] },
      {
        "https://a.example/1": { status: 301, headers: { location: "/2" } },
        "https://a.example/2": { status: 302, headers: { location: "https://b.example/3" } },
        "https://b.example/3": { status: 307, headers: { location: "4?x=1" } },
        "https://b.example/4?x=1": { headers: html, body: "ok" },
      },
    );
    expect(await fetcher.fetchPage("https://a.example/1")).toEqual({
      ok: true,
      value: { finalUrl: "https://b.example/4?x=1", html: "ok" },
    });
  });

  it("decompresses gzip and decodes the declared or meta charset", async () => {
    const { fetcher } = setup(
      { "z.example": [PUBLIC] },
      {
        "https://z.example/": {
          headers: { "content-type": "text/html", "content-encoding": "gzip" },
          body: gzipSync(Buffer.from('<meta charset="iso-8859-1"><title>Cr\xe8me</title>', "latin1")),
        },
      },
    );
    const res = await fetcher.fetchPage("https://z.example/");
    expect(res.ok && res.value.html).toContain("Crème");
    expect(decodeHtml(new TextEncoder().encode("é"), "text/html; charset=bogus-label")).toBe("é");
  });

  it("fetches an image with an image/* type", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 1, 2]);
    const { fetcher } = setup(
      { "img.example": [PUBLIC] },
      { "https://img.example/a.jpg": { headers: { "content-type": "image/jpeg" }, body: bytes } },
    );
    const res = await fetcher.fetchImage("https://img.example/a.jpg");
    expect(res.ok && Array.from(res.value.bytes)).toEqual(Array.from(bytes));
    expect(res.ok && res.value.contentType).toBe("image/jpeg");
  });
});

describe("refusals", () => {
  it.each([
    ["javascript:alert(1)"],
    ["file:///etc/passwd"],
    ["ftp://example.com/"],
    ["gopher://example.com/"],
    ["https://example.com:8080/"],
    ["http://example.com:22/"],
    ["not a url"],
  ])("invalid_url: %s (no DNS, no request)", async (url) => {
    const { fetcher, requests } = setup({}, {});
    expect(await fetcher.fetchPage(url)).toEqual({ ok: false, failure: { code: "invalid_url" } });
    expect(requests).toEqual([]);
  });

  it.each([
    ["http://127.0.0.1/"],
    ["http://[::1]/"],
    ["http://169.254.169.254/latest/meta-data/"],
    ["http://[fd00:ec2::254]/"],
    ["http://[::ffff:127.0.0.1]/"],
    ["http://0x7f.0.0.1/"],
    ["http://2130706433/"],
    ["http://127.1/"],
    ["http://0177.0.0.1/"],
    ["http://10.0.0.1/"],
    ["http://100.64.0.1/"],
    ["http://0.0.0.0/"],
    ["http://[64:ff9b::7f00:1]/"],
  ])("blocks IP literals in any notation: %s", async (url) => {
    const { fetcher, requests } = setup({}, {});
    expect(await fetcher.fetchPage(url)).toEqual({ ok: false, failure: { code: "blocked" } });
    expect(requests).toEqual([]);
  });

  it.each([
    ["loopback", [{ address: "127.0.0.1", family: 4 }]],
    ["metadata", [{ address: "169.254.169.254", family: 4 }]],
    ["CGNAT", [{ address: "100.100.100.100", family: 4 }]],
    ["mapped", [{ address: "::ffff:10.1.2.3", family: 6 }]],
    ["ULA", [{ address: "fd12::1", family: 6 }]],
    ["one private among public answers", [PUBLIC, { address: "192.168.0.10", family: 4 }]],
    ["private AAAA beside a public A", [PUBLIC, { address: "::1", family: 6 }]],
  ] as const)("blocks a name resolving to %s", async (_label, answers) => {
    const { fetcher, requests } = setup({ "evil.example": [...answers] }, {});
    expect(await fetcher.fetchPage("https://evil.example/")).toEqual({
      ok: false,
      failure: { code: "blocked" },
    });
    expect(requests).toEqual([]);
  });

  it("re-validates every redirect hop: into private space, to a bad port, to another scheme", async () => {
    const { fetcher, requests } = setup(
      { "a.example": [PUBLIC], "internal.example": [{ address: "10.0.0.5", family: 4 }] },
      {
        "https://a.example/private": { status: 302, headers: { location: "http://internal.example/admin" } },
        "https://a.example/literal": { status: 301, headers: { location: "http://169.254.169.254/" } },
        "https://a.example/port": { status: 302, headers: { location: "https://a.example:6379/" } },
        "https://a.example/scheme": { status: 302, headers: { location: "file:///etc/passwd" } },
        "https://a.example/empty": { status: 302 },
      },
    );
    expect(await fetcher.fetchPage("https://a.example/private")).toEqual({
      ok: false,
      failure: { code: "blocked" },
    });
    expect(await fetcher.fetchPage("https://a.example/literal")).toEqual({
      ok: false,
      failure: { code: "blocked" },
    });
    expect(await fetcher.fetchPage("https://a.example/port")).toEqual({
      ok: false,
      failure: { code: "invalid_url" },
    });
    expect(await fetcher.fetchPage("https://a.example/scheme")).toEqual({
      ok: false,
      failure: { code: "invalid_url" },
    });
    expect(await fetcher.fetchPage("https://a.example/empty")).toEqual({
      ok: false,
      failure: { code: "http_status", status: 302 },
    });
    expect(requests.every((r) => r.address === PUBLIC.address)).toBe(true);
  });

  it("stops after 3 redirects", async () => {
    const replies: Record<string, { status: number; headers: Record<string, string> }> = {};
    for (let i = 0; i < 6; i++)
      replies[`https://a.example/${i}`] = { status: 302, headers: { location: `/${i + 1}` } };
    const { fetcher, requests } = setup({ "a.example": [PUBLIC] }, replies);
    expect(await fetcher.fetchPage("https://a.example/0")).toEqual({
      ok: false,
      failure: { code: "too_many_redirects" },
    });
    expect(requests).toHaveLength(4);
  });

  it("oversize: by Content-Length, while streaming, and after decompression", async () => {
    const big = "x".repeat(1500);
    const { fetcher } = setup(
      { "a.example": [PUBLIC] },
      {
        "https://a.example/declared": { headers: { ...html, "content-length": "999999" }, body: "small" },
        "https://a.example/streamed": { headers: html, body: [big.slice(0, 700), big.slice(700)] },
        "https://a.example/bomb": {
          headers: { ...html, "content-encoding": "gzip" },
          body: gzipSync(Buffer.from("y".repeat(100_000))),
        },
        "https://a.example/img": { headers: { "content-type": "image/png" }, body: new Uint8Array(2001) },
      },
    );
    for (const path of ["declared", "streamed", "bomb"]) {
      expect(await fetcher.fetchPage(`https://a.example/${path}`), path).toEqual({
        ok: false,
        failure: { code: "too_large" },
      });
    }
    expect(await fetcher.fetchImage("https://a.example/img")).toEqual({
      ok: false,
      failure: { code: "too_large" },
    });
  });

  it("wrong content types: a page must be HTML, an image image/*", async () => {
    const { fetcher } = setup(
      { "a.example": [PUBLIC] },
      {
        "https://a.example/json": { headers: { "content-type": "application/json" }, body: "{}" },
        "https://a.example/none": { body: "<title>x</title>" },
        "https://a.example/html": { headers: html, body: "<svg/>" },
      },
    );
    expect(await fetcher.fetchPage("https://a.example/json")).toEqual({
      ok: false,
      failure: { code: "wrong_type" },
    });
    expect(await fetcher.fetchPage("https://a.example/none")).toEqual({
      ok: false,
      failure: { code: "wrong_type" },
    });
    expect(await fetcher.fetchImage("https://a.example/html")).toEqual({
      ok: false,
      failure: { code: "wrong_type" },
    });
  });

  it("an unknown content encoding or a corrupt gzip body is unreadable", async () => {
    const { fetcher } = setup(
      { "a.example": [PUBLIC] },
      {
        "https://a.example/zstd": { headers: { ...html, "content-encoding": "zstd" }, body: "x" },
        "https://a.example/corrupt": { headers: { ...html, "content-encoding": "gzip" }, body: "not gzip" },
      },
    );
    expect(await fetcher.fetchPage("https://a.example/zstd")).toEqual({
      ok: false,
      failure: { code: "unreadable" },
    });
    expect(await fetcher.fetchPage("https://a.example/corrupt")).toEqual({
      ok: false,
      failure: { code: "unreadable" },
    });
  });

  it("times out on a stalled body and on a resolver that never answers", async () => {
    const { fetcher } = setup(
      { "a.example": [PUBLIC] },
      { "https://a.example/slow": { headers: html, body: "<title>", stall: true } },
      100,
    );
    expect(await fetcher.fetchPage("https://a.example/slow")).toEqual({
      ok: false,
      failure: { code: "timeout" },
    });
    const hanging = createSafeLinkFetcher({ resolve: () => new Promise(() => undefined), timeoutMs: 50 });
    expect(await hanging.fetchPage("https://a.example/")).toEqual({
      ok: false,
      failure: { code: "timeout" },
    });
  });

  it("HTTP errors, DNS failures and connection errors never reveal an address", async () => {
    const { fetcher } = setup(
      { "a.example": [PUBLIC] },
      { "https://a.example/404": { status: 404, headers: html } },
    );
    const results = [
      await fetcher.fetchPage("https://a.example/404"),
      await fetcher.fetchPage("https://nowhere.example/"),
      await fetcher.fetchPage("https://a.example/refused"),
    ];
    expect(results).toEqual([
      { ok: false, failure: { code: "http_status", status: 404 } },
      { ok: false, failure: { code: "dns" } },
      { ok: false, failure: { code: "network" } },
    ]);
    expect(JSON.stringify(results)).not.toMatch(/93\.184|ENOTFOUND|ECONNREFUSED/);
  });

  it("the disabled fetcher never touches anything", async () => {
    const off = createDisabledLinkFetcher();
    expect(await off.fetchPage("https://a.example/")).toEqual({ ok: false, failure: { code: "disabled" } });
    expect(await off.fetchImage("https://a.example/")).toEqual({ ok: false, failure: { code: "disabled" } });
  });

  it("checkTarget strips credentials and fragments", () => {
    expect(checkTarget("https://u:p@a.example:443/x#y")?.toString()).toBe("https://a.example/x");
    expect(checkTarget("http://a.example:80/")?.toString()).toBe("http://a.example/");
  });
});

describe("node transport (loopback only)", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  async function serve(handler: (headers: IncomingHttpHeaders, url: string) => void) {
    const server = createServer((req, res) => {
      handler(req.headers, req.url ?? "");
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<title>pinned</title>");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    close = () => new Promise((r) => server.close(() => r()));
    return (server.address() as AddressInfo).port;
  }

  it("connects to the vetted address, never resolving the host name, and sends no cookie or authorization", async () => {
    const seen: { headers: IncomingHttpHeaders; url: string }[] = [];
    const port = await serve((headers, url) => seen.push({ headers, url }));
    const controller = new AbortController();
    const res = await nodeTransport({
      // A name that does not resolve: the request can only succeed through the pinned lookup.
      url: new URL(`http://pinned.invalid:${port}/page?q=1`),
      address: "127.0.0.1",
      family: 4,
      headers: { "user-agent": LINK_PREVIEW_USER_AGENT, accept: "text/html" },
      signal: controller.signal,
    });
    let body = "";
    for await (const chunk of res.body) body += new TextDecoder().decode(chunk);
    expect(res.status).toBe(200);
    expect(body).toBe("<title>pinned</title>");
    expect(seen[0]?.url).toBe("/page?q=1");
    expect(seen[0]?.headers.host).toBe(`pinned.invalid:${port}`);
    expect(seen[0]?.headers.cookie).toBeUndefined();
    expect(seen[0]?.headers.authorization).toBeUndefined();
  });

  it("the real fetcher refuses loopback before connecting", async () => {
    const seen: string[] = [];
    await serve((_h, url) => seen.push(url));
    const fetcher = createSafeLinkFetcher({ resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
    expect(await fetcher.fetchPage("http://rebind.example/")).toEqual({
      ok: false,
      failure: { code: "blocked" },
    });
    expect(seen).toEqual([]);
  });
});
