// Link safety (spec 05 §1 Zero-XSS): only http(s) and mailto become hrefs; everything else is inert text.

const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** The normalized href when `value` is an absolute http(s)/mailto URL, else undefined. */
export function safeHref(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  // Reject control characters / whitespace tricks ("java\tscript:") before parsing.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-character check
  if (trimmed === "" || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (!SAFE_PROTOCOLS.has(url.protocol)) return undefined;
  if (url.protocol !== "mailto:" && url.hostname === "") return undefined;
  return url.href;
}

/** Display text for a link: host + path without the protocol, trimmed. */
export function linkLabel(href: string): string {
  if (href.startsWith("mailto:")) return href.slice("mailto:".length);
  try {
    const u = new URL(href);
    const path = u.pathname === "/" ? "" : u.pathname;
    const text = `${u.host}${path}`;
    return text.length > 48 ? `${text.slice(0, 47)}…` : text;
  } catch {
    return href;
  }
}

export const SAFE_LINK_REL = "noopener noreferrer nofollow";
