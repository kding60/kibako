// The shared views show a photo by an opaque `/media/<uuid>` address. Here each address stands for a file
// in the vault (Obsidian's own resource address, which changes with the file) or an image on the web.
const urlBySrc = new Map<string, string>();
const srcByUrl = new Map<string, string>();

export function registerImage(url: string): string {
  const known = srcByUrl.get(url);
  if (known) return known;
  const src = `/media/00000000-0000-4000-8000-${(srcByUrl.size + 1).toString(16).padStart(12, "0")}`;
  srcByUrl.set(url, src);
  urlBySrc.set(src, url);
  return src;
}

export function mediaUrl(src: string, _size?: string): string {
  return urlBySrc.get(src) ?? "";
}

/** Vault images have one size. */
export function mediaSrcSet(_src: string): undefined {
  return undefined;
}
