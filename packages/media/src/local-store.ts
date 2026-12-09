// Local-filesystem MediaStore (spec 07 D1): development and tests. Objects are files under `root`;
// the app streams them through the authenticated /media route (no direct URL).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { MEDIA_KEY_PATTERN, type MediaStore } from "@core/domain";

export class LocalMediaStore implements MediaStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  /** Only keys this app generates, and never a path outside the root. */
  private pathOf(key: string): string {
    if (!MEDIA_KEY_PATTERN.test(key)) throw new Error("Refusing an unexpected media key");
    const path = resolve(this.root, ...key.split("/"));
    if (!path.startsWith(this.root + sep)) throw new Error("Refusing a media key outside the store");
    return path;
  }

  async put(key: string, bytes: Uint8Array, _contentType: string): Promise<void> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, bytes, { mode: 0o600 });
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  async signedGetUrl(): Promise<null> {
    return null;
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    try {
      const buf = await readFile(this.pathOf(key));
      return { bytes: new Uint8Array(buf), contentType: "image/webp" };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
}
