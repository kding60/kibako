// SSRF-hardened fetcher for link previews (spec 08 §4). Implements the domain's LinkFetcher port.
// Every hop: http(s) on port 80/443 only, credentials stripped, every DNS answer vetted against the
// address policy, the connection pinned to the vetted address (no second resolution), manual
// redirects (≤ 3), one overall deadline, capped bodies (after decompression), strict content types.
// Expected failures are values; nothing thrown or returned ever names an address.
import { Resolver as DnsResolver } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import {
  type FetchedImage,
  type FetchedPage,
  type FetchFailure,
  type FetchFailureCode,
  type FetchResult,
  type LinkFetcher,
  MAX_PREVIEW_HTML_BYTES,
  MAX_PREVIEW_REDIRECTS,
  MAX_UPLOAD_BYTES,
  PREVIEW_FETCH_TIMEOUT_MS,
} from "@core/domain";
import { classifyAddress, ipLiteral } from "./address-policy.ts";

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

/** Hostname → every address it resolves to. `signal` aborts the lookup (the fetch's deadline). */
export type Resolver = (hostname: string, signal?: AbortSignal) => Promise<ResolvedAddress[]>;

export interface TransportRequest {
  url: URL;
  /** The vetted address to connect to (the request must not resolve `url.hostname` again). */
  address: string;
  family: 4 | 6;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export interface TransportResponse {
  status: number;
  /** Lower-cased header names; repeated headers joined or first value. */
  headers: Record<string, string | undefined>;
  body: AsyncIterable<Uint8Array>;
  destroy(): void;
}

export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export interface SafeFetcherOptions {
  resolve?: Resolver;
  transport?: Transport;
  timeoutMs?: number;
  maxHtmlBytes?: number;
  maxImageBytes?: number;
  maxRedirects?: number;
}

/** Generic: says what it is, nothing about the user or the deployment. */
export const LINK_PREVIEW_USER_AGENT = "Mozilla/5.0 (compatible; RecipeBoxLinkPreview/1.0)";

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

class Failed extends Error {
  constructor(readonly failure: FetchFailure) {
    super(failure.code);
  }
}
const failWith = (code: FetchFailureCode, status?: number): never => {
  throw new Failed(status === undefined ? { code } : { code, status });
};

/** The URL as the fetcher will use it, or a failure: http(s), port 80/443, no credentials, no fragment. */
export function checkTarget(raw: string | URL): URL | undefined {
  let url: URL;
  try {
    url = new URL(raw.toString());
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.port !== "" && url.port !== "80" && url.port !== "443") return undefined;
  if (url.hostname === "") return undefined;
  url.username = "";
  url.password = "";
  url.hash = "";
  return url;
}

export interface DnsResolverOptions {
  /** Per-try query timeout (c-ares), ms. Default 1500. */
  timeoutMs?: number;
  /** Tries per nameserver. Default 2. */
  tries?: number;
  /** Nameservers ("ip" or "ip:port"); default the system's (/etc/resolv.conf). For tests. */
  servers?: string[];
  /** Once one family has answers, how long the other may still take, ms. Default 300. */
  graceMs?: number;
}

type Settled = { ok: true; value: ResolvedAddress[] } | { ok: false; error: unknown };

/**
 * DNS through c-ares (`dns.promises.Resolver`), not `dns.lookup`: lookup runs getaddrinfo on the
 * libuv threadpool, where a hanging nameserver would hold a slot that scrypt (sign-in), zlib and fs
 * need. A and AAAA are asked in parallel, each with its own timeout and the fetch's deadline
 * (cancelled on abort); either may come back empty. IPv4 answers come first (the pinned connection
 * uses the first answer). No /etc/hosts: `localhost` names are refused before resolving.
 */
export function createDnsResolver(options: DnsResolverOptions = {}): Resolver {
  return async (hostname, signal) => {
    const resolver = new DnsResolver({ timeout: options.timeoutMs ?? 1500, tries: options.tries ?? 2 });
    if (options.servers) resolver.setServers(options.servers);
    const cancel = () => resolver.cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    const settle = (p: Promise<string[]>, family: 4 | 6): Promise<Settled> =>
      p.then(
        (list) => ({ ok: true, value: list.map((address) => ({ address, family })) }),
        (error: unknown) => ({ ok: false, error }),
      );
    const v4 = settle(resolver.resolve4(hostname), 4);
    const v6 = settle(resolver.resolve6(hostname), 6);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const first = await Promise.race([
        v4.then((r) => ({ r, other: v6 })),
        v6.then((r) => ({ r, other: v4 })),
      ]);
      if (first.r.ok && first.r.value.length > 0) {
        // One family answered: the other gets a short grace, then is cancelled (a nameserver that
        // never answers AAAA must not hold the fetch until its deadline). What was found is vetted.
        const grace = new Promise<"late">((resolve) => {
          timer = setTimeout(() => resolve("late"), options.graceMs ?? 300);
        });
        if ((await Promise.race([first.other, grace])) === "late") resolver.cancel();
      }
      const [a, b] = await Promise.all([v4, v6]);
      if (!a.ok && !b.ok) throw a.error;
      return [...(a.ok ? a.value : []), ...(b.ok ? b.value : [])];
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  };
}

export const systemResolver: Resolver = createDnsResolver();

/** `localhost` and `*.localhost` (RFC 6761): loopback by definition, whatever DNS says. */
export function isLocalhostName(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, "");
  return name === "localhost" || name.endsWith(".localhost");
}

/** node:http(s) with the connection pinned to `address` via a custom `lookup`; no pooled sockets. */
export const nodeTransport: Transport = (req) =>
  new Promise<TransportResponse>((resolve, reject) => {
    const mod = req.url.protocol === "https:" ? https : http;
    const pinned: LookupFunction = (_hostname, options, callback) => {
      if (options.all) {
        (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [
          { address: req.address, family: req.family },
        ]);
      } else {
        (callback as (e: null, a: string, f: number) => void)(null, req.address, req.family);
      }
    };
    const host = req.url.hostname.startsWith("[") ? req.url.hostname.slice(1, -1) : req.url.hostname;
    const request = mod.request(
      {
        protocol: req.url.protocol,
        hostname: host,
        port: req.url.port || (req.url.protocol === "https:" ? 443 : 80),
        path: `${req.url.pathname}${req.url.search}`,
        method: "GET",
        headers: req.headers,
        agent: false,
        lookup: pinned,
        signal: req.signal,
      },
      (res) => {
        const headers: Record<string, string | undefined> = {};
        for (const [k, v] of Object.entries(res.headers))
          headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
        resolve({ status: res.statusCode ?? 0, headers, body: res, destroy: () => res.destroy() });
      },
    );
    request.on("error", reject);
    request.end();
  });

function mediaType(contentType: string | undefined): string {
  return (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

async function readCapped(res: TransportResponse, cap: number): Promise<Uint8Array> {
  const declared = Number(res.headers["content-length"]);
  if (Number.isFinite(declared) && declared > cap) failWith("too_large");
  const encoding = (res.headers["content-encoding"] ?? "identity").trim().toLowerCase();
  let source: AsyncIterable<Uint8Array> = res.body;
  if (encoding === "gzip" || encoding === "x-gzip" || encoding === "deflate" || encoding === "br") {
    const decoder =
      encoding === "br"
        ? zlib.createBrotliDecompress()
        : encoding === "deflate"
          ? zlib.createInflate()
          : zlib.createGunzip();
    source = Readable.from(res.body).pipe(decoder);
  } else if (encoding !== "identity" && encoding !== "") {
    failWith("unreadable");
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for await (const chunk of source) {
      total += chunk.byteLength;
      if (total > cap) failWith("too_large");
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof Failed) throw error;
    failWith(encoding === "identity" || encoding === "" ? "network" : "unreadable");
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** `Content-Type` charset, else `<meta charset>` in the first 1024 bytes, else UTF-8. */
export function decodeHtml(bytes: Uint8Array, contentType: string | undefined): string {
  let label = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType ?? "")?.[1];
  if (!label) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
    label = /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(label ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export function createSafeLinkFetcher(options: SafeFetcherOptions = {}): LinkFetcher {
  const resolve = options.resolve ?? systemResolver;
  const transport = options.transport ?? nodeTransport;
  const timeoutMs = options.timeoutMs ?? PREVIEW_FETCH_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_PREVIEW_REDIRECTS;

  async function get(
    raw: string,
    accept: string,
    signal: AbortSignal,
  ): Promise<{ finalUrl: URL; res: TransportResponse }> {
    let current = checkTarget(raw) ?? failWith("invalid_url");
    for (let hop = 0; ; hop++) {
      const literal = ipLiteral(current.hostname);
      let addresses: ResolvedAddress[];
      if (literal) {
        addresses = [{ address: literal, family: literal.includes(":") ? 6 : 4 }];
      } else if (isLocalhostName(current.hostname)) {
        return failWith("blocked");
      } else {
        try {
          addresses = await resolve(current.hostname, signal);
        } catch {
          return failWith("dns");
        }
      }
      if (signal.aborted) failWith("timeout");
      if (addresses.length === 0) failWith("dns");
      // Every answer must be public: one private address among public ones is enough to refuse
      // (the client could otherwise be steered there by answer order or a rebinding resolver).
      if (addresses.some((a) => !classifyAddress(a.address).allowed)) failWith("blocked");
      const pick = addresses[0] as ResolvedAddress;
      let res: TransportResponse;
      try {
        res = await transport({
          url: current,
          address: pick.address,
          family: pick.family,
          headers: {
            "user-agent": LINK_PREVIEW_USER_AGENT,
            accept,
            "accept-encoding": "gzip, deflate, br",
            "accept-language": "en",
          },
          signal,
        });
      } catch {
        return failWith(signal.aborted ? "timeout" : "network");
      }
      if (REDIRECTS.has(res.status)) {
        res.destroy();
        const location = res.headers.location;
        if (!location) failWith("http_status", res.status);
        if (hop >= maxRedirects) failWith("too_many_redirects");
        let next: URL;
        try {
          next = new URL(location as string, current);
        } catch {
          return failWith("invalid_url");
        }
        current = checkTarget(next) ?? failWith("invalid_url");
        continue;
      }
      if (res.status < 200 || res.status > 299) {
        res.destroy();
        failWith("http_status", res.status);
      }
      return { finalUrl: current, res };
    }
  }

  async function withDeadline<T>(run: (signal: AbortSignal) => Promise<T>): Promise<FetchResult<T>> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Failed({ code: "timeout" }));
      }, timeoutMs);
    });
    try {
      return { ok: true, value: await Promise.race([run(controller.signal), deadline]) };
    } catch (error) {
      if (error instanceof Failed) return { ok: false, failure: error.failure };
      return { ok: false, failure: { code: controller.signal.aborted ? "timeout" : "network" } };
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  return {
    fetchPage(url: string): Promise<FetchResult<FetchedPage>> {
      return withDeadline(async (signal) => {
        const { finalUrl, res } = await get(url, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1", signal);
        if (!HTML_TYPES.has(mediaType(res.headers["content-type"]))) {
          res.destroy();
          failWith("wrong_type");
        }
        const bytes = await readCapped(res, options.maxHtmlBytes ?? MAX_PREVIEW_HTML_BYTES);
        return { finalUrl: finalUrl.toString(), html: decodeHtml(bytes, res.headers["content-type"]) };
      });
    },
    fetchImage(url: string): Promise<FetchResult<FetchedImage>> {
      return withDeadline(async (signal) => {
        const { finalUrl, res } = await get(
          url,
          "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
          signal,
        );
        const type = mediaType(res.headers["content-type"]);
        if (!type.startsWith("image/")) {
          res.destroy();
          failWith("wrong_type");
        }
        const bytes = await readCapped(res, options.maxImageBytes ?? MAX_UPLOAD_BYTES);
        return { finalUrl: finalUrl.toString(), bytes, contentType: type };
      });
    },
  };
}

/** `LINK_PREVIEWS=off`: never touches the network. */
export function createDisabledLinkFetcher(): LinkFetcher {
  const disabled = async () => ({ ok: false as const, failure: { code: "disabled" as const } });
  return { fetchPage: disabled, fetchImage: disabled };
}
