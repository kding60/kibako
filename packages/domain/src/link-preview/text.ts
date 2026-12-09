// Cleaning untrusted preview text (spec 08 L5, §5). Pure. The output is plain text for React text
// nodes only: never markup, never an attribute other than a title.

/** Named character references that turn up in page metadata and JSON-LD. Numeric ones are decoded generally. */
const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  middot: "·",
  bull: "•",
  deg: "°",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  times: "×",
  copy: "©",
  reg: "®",
  trade: "™",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  euml: "ë",
  aacute: "á",
  agrave: "à",
  acirc: "â",
  auml: "ä",
  aring: "å",
  atilde: "ã",
  iacute: "í",
  igrave: "ì",
  icirc: "î",
  iuml: "ï",
  oacute: "ó",
  ograve: "ò",
  ocirc: "ô",
  ouml: "ö",
  otilde: "õ",
  oslash: "ø",
  uacute: "ú",
  ugrave: "ù",
  ucirc: "û",
  uuml: "ü",
  ntilde: "ñ",
  ccedil: "ç",
  szlig: "ß",
  aelig: "æ",
  oelig: "œ",
  Eacute: "É",
  Agrave: "À",
  Ccedil: "Ç",
  Ntilde: "Ñ",
  Ouml: "Ö",
  Uuml: "Ü",
  Auml: "Ä",
};

/** Decodes `&name;`, `&#123;` and `&#x1F600;`. Invalid code points become U+FFFD; unknown names stay. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});/gi, (whole, ref: string) => {
    if (ref.startsWith("#")) {
      const hex = ref[1] === "x" || ref[1] === "X";
      const code = Number.parseInt(ref.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return "\uFFFD";
      }
      return String.fromCodePoint(code);
    }
    return NAMED[ref] ?? whole;
  });
}

// C0/C1 controls (tab/newline become spaces below), bidi embeddings/overrides/isolates, zero-width
// and BOM characters: none belongs in a one-paragraph preview, and bidi overrides can disguise text.
// Tab, newline and carriage return stay (they collapse to spaces below).
function isInvisible(code: number): boolean {
  return (
    (code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x061c || // Arabic letter mark (a bidi control)
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2069) ||
    code === 0xfeff
  );
}

function removeInvisible(text: string): string {
  let out = "";
  for (const ch of text) {
    if (!isInvisible(ch.codePointAt(0) ?? 0)) out += ch;
  }
  return out;
}

function stripTags(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, " ").replace(/<\/?[a-z][^<>]*>/gi, " ");
}

/**
 * Plain text from an untrusted string: entities decoded (twice at most, for double-encoded JSON-LD),
 * tags stripped, invisible and control characters removed, whitespace collapsed, trimmed, capped at
 * `max` code points with "…". Empty → null.
 */
export function cleanPreviewText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  let text = value.length > max * 8 ? value.slice(0, max * 8) : value;
  text = decodeEntities(text);
  text = stripTags(text);
  text = stripTags(decodeEntities(text));
  text = removeInvisible(text);
  // A removed tag leaves a space; "sauce</i>." must not read "sauce .".
  text = text
    .replace(/\s+/gu, " ")
    .replace(/ ([.,;:!?)\]])/g, "$1")
    .trim();
  if (text === "") return null;
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars
    .slice(0, max - 1)
    .join("")
    .trimEnd()}…`;
}
