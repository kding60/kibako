// From a page's raw metadata to the stored preview (spec 08 §5). Pure.
import { isPlainObject } from "../json.ts";
import type { LinkPreviewMetadata } from "../ports.ts";
import { PREVIEW_TEXT_LIMITS } from "./limits.ts";
import type { RawPageMeta } from "./ports.ts";
import { cleanPreviewText } from "./text.ts";
import { normalizePreviewUrl, resolveImageUrl } from "./url.ts";

const MAX_JSON_LD_SCRIPTS = 10;
const MAX_JSON_LD_CHARS = 256 * 1024;
const MAX_JSON_LD_DEPTH = 6;
const MAX_JSON_LD_NODES = 2000;

interface RecipeLd {
  name?: unknown;
  description?: unknown;
  image?: unknown;
  publisher?: unknown;
}

function isRecipeType(type: unknown): boolean {
  const is = (t: unknown) => typeof t === "string" && /(^|[/#:])Recipe$/i.test(t.trim());
  return Array.isArray(type) ? type.some(is) : is(type);
}

/** The first JSON-LD node typed Recipe, walking arrays and `@graph` (bounded). */
export function findJsonLdRecipe(scripts: readonly string[]): RecipeLd | undefined {
  let visited = 0;
  const walk = (node: unknown, depth: number): RecipeLd | undefined => {
    if (depth > MAX_JSON_LD_DEPTH || visited++ > MAX_JSON_LD_NODES) return undefined;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = walk(item, depth + 1);
        if (found) return found;
      }
      return undefined;
    }
    if (!isPlainObject(node)) return undefined;
    if (isRecipeType(node["@type"])) return node as RecipeLd;
    if ("@graph" in node) return walk(node["@graph"], depth + 1);
    if ("mainEntity" in node) return walk(node.mainEntity, depth + 1);
    return undefined;
  };
  for (const script of scripts.slice(0, MAX_JSON_LD_SCRIPTS)) {
    if (script.length > MAX_JSON_LD_CHARS) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(script.trim());
    } catch {
      continue;
    }
    const found = walk(parsed, 0);
    if (found) return found;
  }
  return undefined;
}

/** Candidate image URLs of a JSON-LD `image` value (string, list, ImageObject), in order. */
function jsonLdImages(value: unknown, depth = 0): string[] {
  if (depth > 3) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.slice(0, 10).flatMap((v) => jsonLdImages(v, depth + 1));
  if (isPlainObject(value)) {
    for (const key of ["url", "contentUrl"]) {
      const v = value[key];
      if (typeof v === "string") return [v];
    }
  }
  return [];
}

function publisherName(value: unknown): unknown {
  if (Array.isArray(value)) return publisherName(value[0]);
  return isPlainObject(value) ? value.name : undefined;
}

/** Every non-empty `<meta>` content for `keys`, in key order then document order (at most 10). */
function metaValues(meta: RawPageMeta, ...keys: string[]): string[] {
  const out: string[] = [];
  for (const key of keys) {
    for (const m of meta.metas) if (m.key === key && m.content.trim() !== "") out.push(m.content);
  }
  return out.slice(0, 10);
}

/** First non-empty `<meta>` content for any of `keys` (in key order). */
function metaValue(meta: RawPageMeta, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const hit = meta.metas.find((m) => m.key === key && m.content.trim() !== "");
    if (hit) return hit.content;
  }
  return undefined;
}

function firstClean(max: number, ...values: unknown[]): string | null {
  for (const v of values) {
    const text = cleanPreviewText(v, max);
    if (text) return text;
  }
  return null;
}

/**
 * Title: og:title → twitter:title → JSON-LD Recipe name → <title>. Site: og:site_name →
 * application-name → JSON-LD publisher. Description: og → twitter → description → JSON-LD.
 * Image: og:image(:secure_url/:url) → JSON-LD Recipe image → twitter:image(:src), resolved and
 * restricted to http(s) on ports 80/443.
 */
export function extractPreview(meta: RawPageMeta, pageUrl: string): LinkPreviewMetadata {
  const recipe = findJsonLdRecipe(meta.jsonLd);
  const L = PREVIEW_TEXT_LIMITS;
  // Open Graph first: it is the page's chosen share image (usually large); JSON-LD lists often start
  // with a small square or a thumbnail-sized crop (seen live, 2026-12-08: a 440 × 400 resize).
  // Every candidate is tried in order, so a broken og:image:secure_url never hides a good og:image.
  const imageCandidates = [
    ...metaValues(meta, "og:image:secure_url", "og:image", "og:image:url"),
    ...jsonLdImages(recipe?.image),
    ...metaValues(meta, "twitter:image", "twitter:image:src"),
  ];
  let imageUrl: string | null = null;
  for (const candidate of imageCandidates) {
    if (typeof candidate !== "string") continue;
    const resolved = resolveImageUrl(candidate, pageUrl, meta.baseHref);
    if (resolved) {
      imageUrl = resolved;
      break;
    }
  }
  return {
    title: firstClean(
      L.title,
      metaValue(meta, "og:title"),
      metaValue(meta, "twitter:title"),
      recipe?.name,
      meta.title,
    ),
    siteName: firstClean(
      L.siteName,
      metaValue(meta, "og:site_name"),
      metaValue(meta, "application-name"),
      publisherName(recipe?.publisher),
    ),
    description: firstClean(
      L.description,
      metaValue(meta, "og:description"),
      metaValue(meta, "twitter:description"),
      metaValue(meta, "description"),
      recipe?.description,
    ),
    finalUrl: normalizePreviewUrl(pageUrl) ?? null,
    imageUrl,
  };
}
