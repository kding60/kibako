// Vercel Blob MediaStore over a PRIVATE store (@vercel/blob). Objects are never publicly readable:
// the app checks the session and the photo's owner on /media/<id>, then streams `get(key)` (like the
// local store), so there is no direct URL and nothing to add to the CSP.
// Credentials: the SDK resolves them itself (BLOB_READ_WRITE_TOKEN, or BLOB_STORE_ID with Vercel's
// OIDC token on a connected project).
import { MEDIA_KEY_PATTERN, type MediaStore } from "@core/domain";
import { del, get, put } from "@vercel/blob";

/** The three SDK calls the store makes; injected in tests. */
export interface VercelBlobClient {
  put: typeof put;
  get: typeof get;
  del: typeof del;
}

/** Keys are random per upload and never rewritten with other bytes: cache for a year. */
export const BLOB_CACHE_MAX_AGE_SECONDS = 31_536_000;

function checked(key: string): string {
  if (!MEDIA_KEY_PATTERN.test(key)) throw new Error("Refusing an unexpected media key");
  return key;
}

/** Error class name only: SDK messages can carry request details; never log them. */
function failure(op: string, error: unknown): Error {
  const name = error instanceof Error ? error.name : "unknown error";
  return new Error(`Vercel Blob ${op} failed (${name})`);
}

export class VercelBlobMediaStore implements MediaStore {
  private readonly client: VercelBlobClient;

  constructor(client: VercelBlobClient = { put, get, del }) {
    this.client = client;
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const pathname = checked(key);
    try {
      await this.client.put(pathname, Buffer.from(bytes), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType,
        cacheControlMaxAge: BLOB_CACHE_MAX_AGE_SECONDS,
      });
    } catch (error) {
      throw failure("PUT", error);
    }
  }

  async delete(key: string): Promise<void> {
    const pathname = checked(key);
    try {
      // A missing blob does not throw.
      await this.client.del(pathname);
    } catch (error) {
      throw failure("DELETE", error);
    }
  }

  async signedGetUrl(): Promise<null> {
    return null;
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const pathname = checked(key);
    let result: Awaited<ReturnType<typeof get>>;
    try {
      result = await this.client.get(pathname, { access: "private" });
    } catch (error) {
      throw failure("GET", error);
    }
    if (result?.statusCode !== 200 || !result.stream) return null;
    const bytes = new Uint8Array(await new Response(result.stream).arrayBuffer());
    return { bytes, contentType: result.blob.contentType ?? "image/webp" };
  }
}
