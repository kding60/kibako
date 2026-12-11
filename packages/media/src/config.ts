// Media configuration (spec 07 §7): parsed with Zod, never echoes values (only variable names), so
// an error message can never leak an R2 secret.
import { resolve } from "node:path";
import { z } from "zod";

const optional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

/** R2 bucket names: 3–63 lowercase letters, digits and hyphens (no dots: virtual-hosted TLS). */
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
/** Cloudflare account ids are 32 hex characters. */
const ACCOUNT = /^[0-9a-f]{32}$/;

export type MediaConfig =
  | { store: "local"; localDir: string; quotaBytes: number }
  | { store: "vercel-blob"; quotaBytes: number }
  | {
      store: "r2";
      quotaBytes: number;
      r2: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };
    };

export class MediaConfigError extends Error {
  constructor(problems: string[]) {
    super(`Invalid media configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "MediaConfigError";
  }
}

const schema = z.object({
  MEDIA_STORE: optional.pipe(z.enum(["local", "r2", "vercel-blob"]).optional()),
  MEDIA_LOCAL_DIR: optional,
  MEDIA_QUOTA_MB: optional.pipe(
    z
      .string()
      .regex(/^\d{1,7}$/, "must be a whole number of MB")
      .transform(Number)
      .pipe(z.number().int().min(1, "must be at least 1"))
      .optional(),
  ),
  R2_ACCOUNT_ID: optional,
  R2_ACCESS_KEY_ID: optional,
  R2_SECRET_ACCESS_KEY: optional,
  R2_BUCKET: optional,
  BLOB_READ_WRITE_TOKEN: optional,
  BLOB_STORE_ID: optional,
});

/**
 * `MEDIA_STORE=local|r2|vercel-blob`. Unset: `vercel-blob` when a Blob store is connected
 * (`BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` present, as Vercel sets them), otherwise `local`. With
 * r2, every `R2_*` variable is required and checked for shape; a missing or malformed one fails fast
 * naming the variable. With vercel-blob, one of the two Blob variables is required. `repoRoot`: the local store
 * writes to `MEDIA_LOCAL_DIR`, a relative value resolved against the repo root (never the process
 * cwd, which differs between `next dev`, scripts and tests), or `<repoRoot>/.data/media` by default.
 */
export function parseMediaConfig(source: Record<string, string | undefined>, repoRoot: string): MediaConfig {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new MediaConfigError(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
  const e = parsed.data;
  const quotaBytes = (e.MEDIA_QUOTA_MB ?? 200) * 1024 * 1024;
  const blobConnected = e.BLOB_READ_WRITE_TOKEN !== undefined || e.BLOB_STORE_ID !== undefined;
  const store = e.MEDIA_STORE ?? (blobConnected ? "vercel-blob" : "local");
  if (store === "local") {
    return { store: "local", localDir: resolve(repoRoot, e.MEDIA_LOCAL_DIR ?? ".data/media"), quotaBytes };
  }
  if (store === "vercel-blob") {
    if (!blobConnected) {
      throw new MediaConfigError([
        "BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID: required when MEDIA_STORE=vercel-blob (connect a private Blob store to the project)",
      ]);
    }
    return { store: "vercel-blob", quotaBytes };
  }
  const problems: string[] = [];
  const need = (name: keyof typeof e, ok: (v: string) => boolean, rule: string) => {
    const v = e[name];
    if (typeof v !== "string") problems.push(`${name}: required when MEDIA_STORE=r2`);
    else if (!ok(v)) problems.push(`${name}: ${rule}`);
  };
  need("R2_ACCOUNT_ID", (v) => ACCOUNT.test(v), "must be the 32-character hex Cloudflare account id");
  need("R2_ACCESS_KEY_ID", (v) => /^[A-Za-z0-9]{16,128}$/.test(v), "must be an R2 API token's access key id");
  need("R2_SECRET_ACCESS_KEY", (v) => v.length >= 32 && !/\s/.test(v), "must be an R2 API token's secret");
  need("R2_BUCKET", (v) => BUCKET.test(v), "3-63 lowercase letters, digits and hyphens");
  if (problems.length > 0) throw new MediaConfigError(problems);
  return {
    store: "r2",
    quotaBytes,
    r2: {
      accountId: e.R2_ACCOUNT_ID as string,
      accessKeyId: e.R2_ACCESS_KEY_ID as string,
      secretAccessKey: e.R2_SECRET_ACCESS_KEY as string,
      bucket: e.R2_BUCKET as string,
    },
  };
}

/** The one origin images may load from besides our own (CSP `img-src`), or undefined for local. */
export function mediaImageOrigin(config: MediaConfig): string | undefined {
  return config.store === "r2" ? r2Origin(config.r2.accountId, config.r2.bucket) : undefined;
}

/** Virtual-hosted R2 S3 endpoint for one bucket: the narrowest host the browser must be allowed. */
export function r2Origin(accountId: string, bucket: string): string {
  return `https://${bucket}.${accountId}.r2.cloudflarestorage.com`;
}
