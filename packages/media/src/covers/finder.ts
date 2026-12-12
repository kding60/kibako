// Cover lookups (2026-12-11): Open Library's search for books, TVmaze's for shows. Only fixed public
// API hosts are called (no user-supplied URL), one request at a time per provider with a pause
// between, a timeout and a size cap. The adapters only read candidates; `pickCover` in the domain
// decides whether one is the same work. Images are never fetched here: the person's browser loads
// them from the provider.
import type { CoverCandidate, CoverFinder, CoverProvider, CoverQuery } from "@core/domain";

const TIMEOUT_MS = 8000;
const MAX_BYTES = 1_000_000;
const USER_AGENT = "Kibako cover lookup (self-hosted personal app)";
/** Pause between two requests to one provider (Open Library asks for restraint; TVmaze allows 20 per 10s). */
const GAP_MS: Record<CoverProvider, number> = { openlibrary: 1000, tvmaze: 600 };
/**
 * Lookups waiting for one provider on this instance, at most. More (a bulk import) are refused at
 * once and recorded as failed, so a later save tries again instead of everyone waiting minutes.
 */
const MAX_WAITING = 30;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface CoverFinderOptions {
  fetch?: FetchLike;
  /** Waits `ms` (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
const strings = (v: unknown) =>
  Array.isArray(v) ? v.flatMap((x) => (str(x) ? [str(x) as string] : [])) : [];

/** Open Library `search.json` docs → candidates with a cover. */
export function openLibraryCandidates(body: unknown): CoverCandidate[] {
  const docs = isRecord(body) && Array.isArray(body.docs) ? body.docs : [];
  return docs.flatMap((doc): CoverCandidate[] => {
    if (!isRecord(doc)) return [];
    const title = str(doc.title);
    const key = str(doc.key);
    const cover = doc.cover_i;
    if (!title || !key || !/^\/works\/OL\d+W$/.test(key)) return [];
    if (typeof cover !== "number" || !Number.isInteger(cover) || cover <= 0) return [];
    const year = doc.first_publish_year;
    return [
      {
        title,
        ...(typeof year === "number" ? { year } : {}),
        creators: strings(doc.author_name),
        imageUrl: `https://covers.openlibrary.org/b/id/${cover}-M.jpg`,
        largeImageUrl: `https://covers.openlibrary.org/b/id/${cover}-L.jpg`,
        sourceUrl: `https://openlibrary.org${key}`,
      },
    ];
  });
}

function tvmazeImage(v: unknown): string | undefined {
  const url = str(v);
  if (!url) return undefined;
  try {
    const u = new URL(url);
    u.protocol = "https:";
    return u.hostname === "static.tvmaze.com" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** TVmaze `search/shows` results → candidates with an image. */
export function tvmazeCandidates(body: unknown): CoverCandidate[] {
  const results = Array.isArray(body) ? body : [];
  return results.flatMap((r): CoverCandidate[] => {
    const show = isRecord(r) && isRecord(r.show) ? r.show : undefined;
    if (!show) return [];
    const title = str(show.name);
    const page = str(show.url);
    const image = isRecord(show.image) ? show.image : undefined;
    const medium = tvmazeImage(image?.medium);
    const original = tvmazeImage(image?.original);
    if (!title || !page?.startsWith("https://www.tvmaze.com/") || !(medium ?? original)) return [];
    const premiered = str(show.premiered);
    const year = premiered && /^\d{4}/.test(premiered) ? Number(premiered.slice(0, 4)) : undefined;
    return [
      {
        title,
        ...(year !== undefined ? { year } : {}),
        imageUrl: (medium ?? original) as string,
        largeImageUrl: (original ?? medium) as string,
        sourceUrl: page,
      },
    ];
  });
}

export function searchUrl(query: CoverQuery): string {
  if (query.provider === "openlibrary") {
    const params = new URLSearchParams({ title: query.title });
    if (query.creator) params.set("author", query.creator);
    params.set("fields", "key,title,author_name,first_publish_year,cover_i");
    params.set("limit", "10");
    return `https://openlibrary.org/search.json?${params.toString()}`;
  }
  return `https://api.tvmaze.com/search/shows?${new URLSearchParams({ q: query.title }).toString()}`;
}

/** The body as JSON, refusing a non-2xx answer or more than MAX_BYTES (counted as they arrive). */
async function readJson(res: Response): Promise<unknown> {
  if (!res.ok) throw new Error(`cover lookup: HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? "0") > MAX_BYTES) {
    throw new Error("cover lookup: response too large");
  }
  const reader = res.body?.getReader();
  if (!reader) return JSON.parse(await res.text());
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      throw new Error("cover lookup: response too large");
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** The network CoverFinder. Requests to one provider run one after another, `GAP_MS` apart. */
export function createCoverFinder(options: CoverFinderOptions = {}): CoverFinder {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const queues = new Map<CoverProvider, Promise<unknown>>();
  const waiting = new Map<CoverProvider, number>();
  return {
    search(query) {
      const depth = waiting.get(query.provider) ?? 0;
      if (depth >= MAX_WAITING) return Promise.reject(new Error("cover lookup: too many waiting"));
      waiting.set(query.provider, depth + 1);
      const previous = queues.get(query.provider) ?? Promise.resolve();
      const run = previous
        .catch(() => undefined)
        .then(async () => {
          try {
            const res = await doFetch(searchUrl(query), {
              headers: { accept: "application/json", "user-agent": USER_AGENT },
              redirect: "error",
              signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            const body = await readJson(res);
            return query.provider === "openlibrary" ? openLibraryCandidates(body) : tvmazeCandidates(body);
          } finally {
            await sleep(GAP_MS[query.provider]);
            waiting.set(query.provider, (waiting.get(query.provider) ?? 1) - 1);
          }
        });
      queues.set(query.provider, run);
      return run;
    },
  };
}

/** COVERS=off: never searches. */
export function createDisabledCoverFinder(): CoverFinder {
  return { search: async () => [] };
}
