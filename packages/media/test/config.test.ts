import { describe, expect, it } from "vitest";
import { MediaConfigError, mediaImageOrigin, parseMediaConfig } from "../src/index.ts";

const r2 = {
  MEDIA_STORE: "r2",
  R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  R2_ACCESS_KEY_ID: "0123456789abcdef0123456789abcdef",
  R2_SECRET_ACCESS_KEY: "super-secret-value-0123456789abcdef-xyz",
  R2_BUCKET: "brain-media",
};

describe("parseMediaConfig", () => {
  it("defaults to the local store under the given directory, 200 MB", () => {
    expect(parseMediaConfig({}, "/repo")).toEqual({
      store: "local",
      localDir: "/repo/.data/media",
      quotaBytes: 200 * 1024 * 1024,
    });
    expect(parseMediaConfig({ MEDIA_LOCAL_DIR: "scratch/media" }, "/repo")).toMatchObject({
      localDir: "/repo/scratch/media",
    });
    expect(parseMediaConfig({ MEDIA_LOCAL_DIR: "/tmp/m", MEDIA_QUOTA_MB: "50" }, "/x")).toMatchObject({
      localDir: "/tmp/m",
      quotaBytes: 50 * 1024 * 1024,
    });
  });

  it("vercel-blob: chosen explicitly, or by default when a Blob store is connected", () => {
    expect(parseMediaConfig({ BLOB_STORE_ID: "store_abc" }, "/x")).toEqual({
      store: "vercel-blob",
      quotaBytes: 200 * 1024 * 1024,
    });
    expect(
      parseMediaConfig({ MEDIA_STORE: "vercel-blob", BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x" }, "/x").store,
    ).toBe("vercel-blob");
    // An explicit choice wins over a connected store.
    expect(parseMediaConfig({ MEDIA_STORE: "local", BLOB_STORE_ID: "store_abc" }, "/x").store).toBe("local");
    expect(mediaImageOrigin(parseMediaConfig({ BLOB_STORE_ID: "store_abc" }, "/x"))).toBeUndefined();
  });

  it("vercel-blob without a connected store fails fast, naming the variables", () => {
    expect(() => parseMediaConfig({ MEDIA_STORE: "vercel-blob" }, "/x")).toThrow(
      /BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID/,
    );
  });

  it("r2: parses, and allows exactly the bucket's virtual-hosted origin in img-src", () => {
    const c = parseMediaConfig(r2, "/x");
    expect(c.store).toBe("r2");
    expect(mediaImageOrigin(c)).toBe(
      "https://brain-media.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    );
    expect(mediaImageOrigin(parseMediaConfig({}, "/x"))).toBeUndefined();
  });

  it("r2 with missing or malformed variables fails fast, naming them, never echoing a value", () => {
    let caught: unknown;
    try {
      parseMediaConfig(
        { ...r2, R2_ACCESS_KEY_ID: "", R2_BUCKET: "Bad.Bucket", R2_SECRET_ACCESS_KEY: "short" },
        "/x",
      );
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(MediaConfigError);
    const message = (caught as Error).message;
    expect(message).toContain("R2_ACCESS_KEY_ID: required when MEDIA_STORE=r2");
    expect(message).toContain("R2_BUCKET");
    expect(message).toContain("R2_SECRET_ACCESS_KEY");
    expect(message).not.toContain("short");
    expect(message).not.toContain("Bad.Bucket");
    expect(() => parseMediaConfig({ MEDIA_STORE: "s3" }, "/x")).toThrow(MediaConfigError);
    expect(() => parseMediaConfig({ MEDIA_QUOTA_MB: "1.5" }, "/x")).toThrow(/whole number/);
  });
});
