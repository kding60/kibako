import "server-only";
import { MAX_UPLOAD_BYTES, type MediaService, READ_ONLY_DEMO_MESSAGE } from "@core/domain";
import { z } from "zod";
import { type MediaErrorDto, mediaErrorMessage, type UploadResponse, usageDto } from "@/lib/media/messages";
import type { Principal } from "./principal.ts";

/**
 * Photo upload and serving (spec 07 §4.1, §4.3), as factories so tests can inject the session and a
 * MediaService. Thin: auth → parse → one service call → map. The rules live in MediaService.
 */
export interface MediaRouteDeps {
  /** The signed-in user and whether they may write (spec 09), or null. */
  getUser: () => Promise<(Principal & { id: string }) | null>;
  media: (principal: Principal) => MediaService;
  /** Origins allowed to POST uploads (the app's own). */
  allowedOrigins: () => readonly string[];
}

const NO_STORE = { "Cache-Control": "no-store" } as const;

function json(body: UploadResponse, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

function fail(status: number, error: MediaErrorDto, headers?: Record<string, string>): Response {
  return json({ ok: false, error }, status, headers);
}

/** Reads at most `max` bytes; undefined when the body is longer (the rest is not read). */
async function readCapped(request: Request, max: number): Promise<Uint8Array | undefined> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** `POST /api/media`: the raw image bytes as the body (any Content-Type; magic bytes decide). */
export function createUploadHandler(deps: MediaRouteDeps) {
  return async function handleUpload(request: Request): Promise<Response> {
    const user = await deps.getUser();
    if (!user) return fail(401, { code: "UNAUTHENTICATED", message: "Sign in to upload photos." });
    // Cookie-authenticated and state-changing: same-origin only (no CORS on this route).
    const origin = request.headers.get("origin");
    if (!origin || !deps.allowedOrigins().includes(origin)) {
      return fail(403, { code: "FORBIDDEN", message: "Uploads are only accepted from this app." });
    }
    // The public demo (spec 09): MediaService refuses it anyway; answering before the body is read
    // spares the server a 4 MiB read for nothing.
    if (user.readOnly) return fail(403, { code: "READ_ONLY_DEMO", message: READ_ONLY_DEMO_MESSAGE });
    const tooLarge = () =>
      fail(413, {
        code: "MEDIA_REJECTED",
        message: mediaErrorMessage({
          code: "MEDIA_REJECTED",
          reason: "too_large",
          maxBytes: MAX_UPLOAD_BYTES,
          minEdge: 0,
        }),
      });
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) return tooLarge();
    const bytes = await readCapped(request, MAX_UPLOAD_BYTES);
    if (!bytes) return tooLarge();

    const result = await deps.media(user).upload(user.id, bytes);
    if (result.ok) {
      const { id, src, width, height, usage } = result.value;
      return json({ ok: true, id, src, width, height, usage: usageDto(usage) }, 201);
    }
    const e = result.error;
    const message = mediaErrorMessage(e);
    switch (e.code) {
      case "MEDIA_REJECTED":
        return fail(e.reason === "too_large" ? 413 : 422, { code: e.code, message });
      case "QUOTA_EXCEEDED":
        return fail(409, { code: e.code, message, usage: usageDto(e.usage) });
      case "RATE_LIMITED":
        return fail(
          429,
          { code: e.code, message, retryAfterSeconds: e.retryAfterSeconds },
          { "Retry-After": String(e.retryAfterSeconds) },
        );
      case "NOT_FOUND":
        return fail(404, { code: e.code, message });
      case "READ_ONLY_DEMO":
        return fail(403, { code: e.code, message });
    }
  };
}

const sizeSchema = z.enum(["s", "m", "l"]).catch("m");

/**
 * `GET /media/<id>?size=s|m|l`: signed-in owner only. Another user's id, an unknown id or a
 * malformed one are all the same 404. R2: a 302 to a presigned URL (cached privately until shortly
 * before it expires); local: the bytes.
 */
export function createServeHandler(deps: Omit<MediaRouteDeps, "allowedOrigins">) {
  return async function serveMedia(request: Request, id: string): Promise<Response> {
    const user = await deps.getUser();
    if (!user) return new Response("Not signed in", { status: 401, headers: NO_STORE });
    const size = sizeSchema.parse(new URL(request.url).searchParams.get("size") ?? "m");
    const result = await deps.media(user).open(user.id, id, size);
    if (!result.ok) return new Response("Not found", { status: 404, headers: NO_STORE });
    const opened = result.value;
    if (opened.kind === "redirect") {
      const maxAge = Math.max(0, Math.floor((opened.expiresAt.getTime() - Date.now()) / 1000) - 60);
      return new Response(null, {
        status: 302,
        headers: { Location: opened.url, "Cache-Control": `private, max-age=${maxAge}`, Vary: "Cookie" },
      });
    }
    return new Response(opened.bytes as Uint8Array<ArrayBuffer>, {
      status: 200,
      headers: {
        "Content-Type": opened.contentType,
        "Content-Length": String(opened.bytes.byteLength),
        "Cache-Control": "private, max-age=3600",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  };
}

/**
 * `DELETE /api/media/<id>`: the photo control discards its own upload that was never saved (replaced
 * or removed before Save), instead of leaving it to count until GC. Owner only, same origin only;
 * an upload already saved to a record, another user's or an unknown id: 404.
 */
export function createDiscardHandler(deps: MediaRouteDeps) {
  return async function discardMedia(request: Request, id: string): Promise<Response> {
    const user = await deps.getUser();
    if (!user) return new Response(null, { status: 401, headers: NO_STORE });
    const origin = request.headers.get("origin");
    if (!origin || !deps.allowedOrigins().includes(origin)) {
      return new Response(null, { status: 403, headers: NO_STORE });
    }
    const result = await deps.media(user).discardUnsaved(user.id, id);
    if (result.ok) return new Response(null, { status: 204, headers: NO_STORE });
    return new Response(null, {
      status: result.error.code === "READ_ONLY_DEMO" ? 403 : 404,
      headers: NO_STORE,
    });
  };
}

export interface MediaGcRouteDeps {
  /** `CRON_SECRET`; unset → the route refuses every call. */
  cronSecret: () => string | undefined;
  listUserIds: () => Promise<string[]>;
  media: () => MediaService;
  /**
   * Other daily housekeeping run first, once the secret checks out (spec 09 D9: expired demo
   * sessions). Its counts are added to the response; a failure is logged and does not stop the GC.
   */
  housekeeping?: () => Promise<Record<string, number>>;
  /** Users per run (default 200) and a time budget (default 45 s): the next run continues. */
  maxUsers?: number;
  budgetMs?: number;
  /** Rows per user per run (default 100; the next run continues). */
  batch?: number;
  now?: () => number;
}

function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/**
 * `GET /api/cron/media-gc` (Vercel Cron, daily; spec 07 §4.6): `collectGarbage` for each user,
 * bounded per run. Vercel sends `Authorization: Bearer ${CRON_SECRET}`; anything else is a 401.
 * With more users than one run takes, each day starts at a different offset so all get their turn.
 */
export function createMediaGcHandler(deps: MediaGcRouteDeps) {
  return async function collectMediaGarbage(request: Request): Promise<Response> {
    const secret = deps.cronSecret();
    const auth = request.headers.get("authorization") ?? "";
    if (!secret || !sameSecret(auth, `Bearer ${secret}`)) {
      return new Response(null, { status: 401, headers: NO_STORE });
    }
    let housekeeping: Record<string, number> = {};
    if (deps.housekeeping) {
      try {
        housekeeping = await deps.housekeeping();
      } catch (error) {
        console.error("[cron] housekeeping failed:", error instanceof Error ? error.message : error);
      }
    }
    const now = deps.now ?? Date.now;
    const started = now();
    const maxUsers = deps.maxUsers ?? 200;
    const budgetMs = deps.budgetMs ?? 45_000;
    const users = await deps.listUserIds();
    const offset = users.length > maxUsers ? (Math.floor(started / 86_400_000) * maxUsers) % users.length : 0;
    const totals = { users: 0, deleted: 0, freedBytes: 0, failed: 0, deferred: 0, reattached: 0, errors: 0 };
    for (let i = 0; i < Math.min(maxUsers, users.length); i++) {
      if (now() - started > budgetMs) break;
      const userId = users[(offset + i) % users.length];
      if (!userId) break;
      try {
        // A small batch and the run's deadline: one user's GC cannot overrun the function's budget.
        const r = await deps.media().collectGarbage(userId, {
          batch: deps.batch ?? 100,
          deadline: new Date(started + budgetMs),
        });
        totals.deleted += r.deleted;
        totals.freedBytes += r.freedBytes;
        totals.failed += r.failed;
        totals.deferred += r.deferred;
        totals.reattached += r.reattached;
      } catch (error) {
        totals.errors++;
        console.error("[media-gc] user failed:", error instanceof Error ? error.message : error);
      }
      totals.users++;
    }
    return Response.json(
      { ...totals, of: users.length, ...housekeeping },
      { status: 200, headers: NO_STORE },
    );
  };
}
