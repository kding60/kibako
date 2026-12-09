// Link-preview ports (spec 08): the network fetcher and the HTML reader are adapters (@core/media);
// the domain never opens a socket or parses markup itself.

/** Why a fetch failed (stored in `link_previews.failure`). Never carries an address or a system message. */
export type FetchFailureCode =
  | "invalid_url"
  | "blocked"
  | "dns"
  | "timeout"
  | "too_large"
  | "wrong_type"
  | "http_status"
  | "too_many_redirects"
  | "network"
  | "unreadable"
  | "disabled";

export interface FetchFailure {
  code: FetchFailureCode;
  /** The HTTP status for `http_status`. */
  status?: number;
}

export type FetchResult<T> = { ok: true; value: T } | { ok: false; failure: FetchFailure };

export interface FetchedPage {
  /** The URL after redirects (credentials removed). */
  finalUrl: string;
  /** The body decoded to text (≤ the HTML cap). */
  html: string;
}

export interface FetchedImage {
  finalUrl: string;
  bytes: Uint8Array;
  /** The response's declared `image/*` type (the media pipeline still sniffs the bytes). */
  contentType: string;
}

/**
 * SSRF-hardened HTTP(S) client (spec 08 §4). Expected failures are values; implementations must
 * never throw for a bad URL, a hostile server or the network.
 */
export interface LinkFetcher {
  fetchPage(url: string): Promise<FetchResult<FetchedPage>>;
  fetchImage(url: string): Promise<FetchResult<FetchedImage>>;
}

/** What the HTML adapter extracts: raw strings, entity-decoded by the parser, not yet cleaned. */
export interface RawPageMeta {
  /** Text of the first `<title>`. */
  title?: string;
  /** `<meta>` tags with a key (`property`, `name` or `itemprop`, lower-cased) and `content`. */
  metas: Array<{ key: string; content: string }>;
  /** `<base href>`, when present. */
  baseHref?: string;
  /** Text of `<script type="application/ld+json">` elements (not decoded: script text is raw). */
  jsonLd: string[];
}

export interface HtmlMetaReader {
  read(html: string): RawPageMeta;
}
