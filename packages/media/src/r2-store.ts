// Cloudflare R2 MediaStore (spec 07 D1/§4.5) over its S3-compatible API with aws4fetch (SigV4,
// service "s3", region "auto"). Virtual-hosted URLs: https://<bucket>.<account>.r2.cloudflarestorage.com/<key>.
// Built against https://developers.cloudflare.com/r2/api/s3/ (presigned URLs, aws4fetch example).
import { MEDIA_KEY_PATTERN, type MediaStore } from "@core/domain";
import { AwsClient } from "aws4fetch";
import { r2Origin } from "./config.ts";

export interface R2Options {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Injected for tests; defaults to global fetch. */
  fetch?: typeof fetch;
  /** Injected for tests; defaults to Date.now. */
  now?: () => number;
}

/** Objects never change under a key (keys are random per upload), so browsers may keep them. */
export const R2_OBJECT_CACHE_CONTROL = "private, max-age=31536000, immutable";

/** `20260301T100000Z` (SigV4 X-Amz-Date). */
function amzDate(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

export class R2MediaStore implements MediaStore {
  private readonly client: AwsClient;
  private readonly origin: string;
  private readonly doFetch: typeof fetch;
  private readonly now: () => number;

  constructor(opts: R2Options) {
    this.client = new AwsClient({
      accessKeyId: opts.accessKeyId,
      secretAccessKey: opts.secretAccessKey,
      service: "s3",
      region: "auto",
    });
    this.origin = r2Origin(opts.accountId, opts.bucket);
    this.doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
    this.now = opts.now ?? Date.now;
  }

  /** Each path segment percent-encoded (aws4fetch does not encode keys; spec'd key chars are safe anyway). */
  urlOf(key: string): string {
    if (!MEDIA_KEY_PATTERN.test(key)) throw new Error("Refusing an unexpected media key");
    return `${this.origin}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }

  private async send(request: Request): Promise<Response> {
    const signed = await this.client.sign(request);
    return this.doFetch(signed);
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    // The payload hash is signed (not UNSIGNED-PAYLOAD): R2 rejects a body altered in transit.
    const body = new Uint8Array(bytes);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
    const sha256 = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
    const signed = await this.client.sign(this.urlOf(key), {
      method: "PUT",
      body,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": R2_OBJECT_CACHE_CONTROL,
        "X-Amz-Content-Sha256": sha256,
      },
    });
    const res = await this.doFetch(signed);
    await res.body?.cancel();
    // Status only: R2 error bodies can echo request details; never log them.
    if (!res.ok) throw new Error(`R2 PUT failed with HTTP ${res.status}`);
  }

  async delete(key: string): Promise<void> {
    const res = await this.send(new Request(this.urlOf(key), { method: "DELETE" }));
    await res.body?.cancel();
    // S3 DeleteObject answers 204 for a missing key too; tolerate 404 from any proxy in between.
    if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE failed with HTTP ${res.status}`);
  }

  /**
   * Presigned GET. The signing time is rounded down to windows of half the TTL, so every request in
   * one window gets the same URL (the browser's cache key) and each URL stays valid for at least
   * half the TTL after it is handed out.
   */
  async signedGetUrl(key: string, ttlSeconds: number): Promise<{ url: string; expiresAt: Date }> {
    const ttl = Math.max(2, Math.min(604_800, Math.trunc(ttlSeconds)));
    const windowMs = Math.floor(ttl / 2) * 1000;
    const signedAt = Math.floor(this.now() / windowMs) * windowMs;
    const url = new URL(this.urlOf(key));
    url.searchParams.set("X-Amz-Expires", String(ttl));
    const signed = await this.client.sign(new Request(url, { method: "GET" }), {
      aws: { signQuery: true, datetime: amzDate(signedAt) },
    });
    return { url: signed.url, expiresAt: new Date(signedAt + ttl * 1000) };
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const res = await this.send(new Request(this.urlOf(key), { method: "GET" }));
    if (res.status === 404) {
      await res.body?.cancel();
      return null;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`R2 GET failed with HTTP ${res.status}`);
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get("Content-Type") ?? "application/octet-stream",
    };
  }
}
