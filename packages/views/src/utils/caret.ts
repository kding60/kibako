// Where in a note's own words the person pressed, going by the letters before that spot on the page.

/** `letters`: how many stand before it, in this item of the list or in the whole section. */
export interface Spot {
  item: number | null;
  /** The item's date stands apart from its words. */
  dated: boolean;
  letters: number;
}

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

const lettersIn = (text: string) => text.replace(/\s/g, "").length;

export function lettersBefore(root: HTMLElement, x: number, y: number): Spot | null {
  const doc = root.ownerDocument as CaretDocument;
  const range = doc.caretRangeFromPoint?.(x, y);
  const spot = doc.caretPositionFromPoint?.(x, y);
  const node = spot?.offsetNode ?? range?.startContainer;
  const offset = spot?.offset ?? range?.startOffset ?? 0;
  if (!node || !root.contains(node)) return null;
  const el = node.nodeType === 3 ? node.parentElement : (node as Element);
  const item = el?.closest<HTMLElement>("[data-item]") ?? null;
  const from = item && root.contains(item) ? item : root;
  const walk = doc.createTreeWalker(from, 4 /* text */);
  let letters = 0;
  for (let text = walk.nextNode(); text; text = walk.nextNode()) {
    if (text !== node && node.compareDocumentPosition(text) & 4 /* following */) break;
    if (text.parentElement?.closest("[aria-hidden=true], button, .sr-only")) continue;
    if (text === node) letters += lettersIn((text.nodeValue ?? "").slice(0, offset));
    else letters += lettersIn(text.nodeValue ?? "");
  }
  return {
    item: from === item ? Number(item.dataset.item) : null,
    dated: item?.dataset.dated !== undefined,
    letters,
  };
}

/** What the page doesn't show, as long as it is: marks, and where a link goes. */
const blank = (text: string) => text.replace(/[^\n]/g, " ");
/** A block of code, with its first and its last line; one nobody closed goes on to the end. */
const CODE =
  /^([ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?(`{3,}|~{3,})[^`\n]*)(?:\n([\s\S]*?))??(?:\n([ \t>]*\2[`~]*[ \t]*)$|(?![\s\S]))/gm;

function shown(source: string): string {
  let seen = "";
  let from = 0;
  for (const code of source.matchAll(CODE)) {
    const [all, first = "", , words, last] = code;
    seen += shownWords(source.slice(from, code.index)) + blank(first);
    // Every letter of it is one.
    const deep = /^[ \t>]*/.exec(first)?.[0].match(/>/g)?.length ?? 0;
    const marks = new RegExp(`^(?:[ \\t]*>){0,${deep}}`, "gm");
    if (words !== undefined) seen += `\n${words.replace(marks, blank)}`;
    if (last !== undefined) seen += `\n${blank(last)}`;
    from = code.index + all.length;
  }
  return seen + shownWords(source.slice(from));
}

const CALLOUT = /^([ \t]*\[!)([^\]|]+)([^\]]*\][+-]?)(?=\s|$)(.*)$/;
/** A line without what it starts with: the marks of a quote, a list or a heading, or the kind of a callout. */
function withoutMarks(line: string): string {
  const quote = /^(?:[ \t]*>)*/.exec(line)?.[0] ?? "";
  const rest = line.slice(quote.length);
  const [, open = "", kind = "", close = "", title = ""] = (quote && CALLOUT.exec(rest)) || [];
  // Without a title it has its kind for one.
  if (kind) return blank(quote + open) + (title.trim() === "" ? kind : blank(kind)) + blank(close) + title;
  return blank(quote) + rest.replace(/^[ \t]*(?:(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+)+(?:\[.\][ \t]+)?/, blank);
}

function shownWords(source: string): string {
  return (
    source
      .replace(/^.+$/gm, withoutMarks)
      .replace(
        /(!?\[\[)([^\]|]*\|)?([^\]]*)(\]\])/g,
        (_, a, target = "", words, z) => blank(a + target) + words + blank(z),
      )
      .replace(/(!?\[)([^\]]*)(\]\([^)]*\))/g, (_, a, words, z) => blank(a) + words + blank(z))
      // A line between two parts.
      .replace(/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, blank)
      // The lines of a table, and the row that is only lines.
      .replace(/^[ \t]*\|[ \t|:-]+$/gm, blank)
      .replace(/^[ \t]*\|.*$/gm, (row) => row.replaceAll("|", " "))
      .replace(/\*\*|__|~~|==|`+|(?<![\p{L}\p{N}])[*_](?=\S)|(?<=\S)[*_](?![\p{L}\p{N}])/gu, blank)
  );
}

/** The place in the words that has as many letters before it as were pressed after. */
export function placeIn(source: string, { item, dated, letters }: Spot): number {
  const seen = shown(source);
  let from = 0;
  let to = source.length;
  if (item !== null) {
    const mark = dated
      ? /^[-*+][ \t]+\d{4}-\d\d-\d\d[ \t]*[:–—-]?[ \t]*/gm
      : /^(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t]+)?(?=\S)/gm;
    const starts = [...source.matchAll(mark)];
    const start = starts[item];
    if (start) {
      from = start.index + start[0].length;
      to = (starts[item + 1]?.index ?? source.length + 1) - 1;
    }
  }
  if (letters === 0) {
    while (from < to && /\s/.test(seen[from] ?? "")) from += 1;
    return from;
  }
  let left = letters;
  for (let i = from; i < to; i++) {
    if (/\s/.test(seen[i] ?? "")) continue;
    left -= 1;
    if (left === 0) return i + 1;
  }
  return to;
}
