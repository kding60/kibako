// Browser side of a photo upload (spec 07 §4.1): decode and downscale the picked file (long edge at
// most 2400px, which also drops its EXIF: location, camera, time), then send the JPEG as the body of
// `POST /api/media` with progress. The server checks everything again; this only saves bandwidth.
import { z } from "zod";
import { UPLOAD_MAX_BYTES, type UploadResponse } from "./messages";

const usageSchema = z.object({
  usedBytes: z.number(),
  usedCount: z.number(),
  heldBytes: z.number(),
  heldCount: z.number(),
  unsavedBytes: z.number(),
  unsavedCount: z.number(),
  limitBytes: z.number(),
  nextReleaseAt: z.string().nullable(),
  level: z.enum(["ok", "warn", "critical", "full"]),
  photosLeft: z.number(),
  holdDays: z.number(),
});

/** The route's answer, parsed (it is still input from the network). */
export const uploadResponseSchema: z.ZodType<UploadResponse> = z.union([
  z.object({
    ok: z.literal(true),
    id: z.string(),
    src: z.string().regex(/^\/media\/[0-9a-f-]{36}$/),
    width: z.number(),
    height: z.number(),
    usage: usageSchema,
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({
      code: z.enum([
        "MEDIA_REJECTED",
        "QUOTA_EXCEEDED",
        "RATE_LIMITED",
        "NOT_FOUND",
        "UNAUTHENTICATED",
        "FORBIDDEN",
        "BAD_REQUEST",
        "READ_ONLY_DEMO",
      ]),
      message: z.string().max(500),
      usage: usageSchema.optional(),
      retryAfterSeconds: z.number().optional(),
    }),
  }),
]);

export const CLIENT_MAX_EDGE = 2400;

export type PrepareResult =
  | { ok: true; blob: Blob; width: number; height: number }
  | { ok: false; message: string };

const UNREADABLE = "That file isn't a photo this browser can read. Choose a JPEG, PNG or WebP photo.";

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** The longest edge capped at `max`, keeping the aspect ratio. */
export function fitWithin(
  width: number,
  height: number,
  max = CLIENT_MAX_EDGE,
): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function prepareImage(file: Blob): Promise<PrepareResult> {
  if (file.size === 0) return { ok: false, message: "That file is empty. Choose a photo." };
  if (file.type && !file.type.startsWith("image/")) return { ok: false, message: UNREADABLE };
  let bitmap: ImageBitmap;
  try {
    // Applies the EXIF orientation, so the pixels are upright before the metadata is dropped.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return { ok: false, message: UNREADABLE };
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ok: false, message: UNREADABLE };
    ctx.imageSmoothingQuality = "high";
    // JPEG has no alpha: a transparent PNG would come out black where it was see-through.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    for (const quality of [0.88, 0.78, 0.66]) {
      const blob = await canvasBlob(canvas, quality);
      if (!blob) break;
      if (blob.size <= UPLOAD_MAX_BYTES) return { ok: true, blob, ...size };
    }
    return {
      ok: false,
      message: "That photo is too large to upload, even after shrinking. Try a smaller one.",
    };
  } finally {
    bitmap.close();
  }
}

export interface UploadHandle {
  done: Promise<UploadResponse>;
  abort: () => void;
}

const NETWORK = "The upload didn't finish. Check your connection and try again.";

/** Sends the prepared image; `onProgress` gets 0..1 while the bytes go up. */
export function uploadPhoto(blob: Blob, onProgress: (fraction: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const done = new Promise<UploadResponse>((resolve) => {
    xhr.open("POST", "/api/media");
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", blob.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const parsed = uploadResponseSchema.safeParse(xhr.response);
      resolve(parsed.success ? parsed.data : { ok: false, error: { code: "BAD_REQUEST", message: NETWORK } });
    };
    xhr.onerror = () => resolve({ ok: false, error: { code: "BAD_REQUEST", message: NETWORK } });
    xhr.onabort = () => resolve({ ok: false, error: { code: "BAD_REQUEST", message: "Upload cancelled." } });
    xhr.send(blob);
  });
  return { done, abort: () => xhr.abort() };
}

/**
 * Discards an upload this control made and the form never saved (replaced or removed before Save),
 * so it stops counting now instead of after a day. Best effort: any failure is ignored (GC frees it).
 */
export function discardUpload(src: string): void {
  const id = /^\/media\/([0-9a-f-]{36})$/.exec(src)?.[1];
  if (!id) return;
  void fetch(`/api/media/${id}`, { method: "DELETE", credentials: "same-origin", keepalive: true }).catch(
    () => undefined,
  );
}
