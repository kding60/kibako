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
const blank = (text: string) => " ".repeat(text.length);
function shown(source: string): string {
  return (
    source
      .replace(/^[ \t]*(?:(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+)+(?:\[.\][ \t]+)?/gm, blank)
      .replace(
        /(!?\[\[)([^\]|]*\|)?([^\]]*)(\]\])/g,
        (_, a, target = "", words, z) => blank(a + target) + words + blank(z),
      )
      .replace(/(!?\[)([^\]]*)(\]\([^)]*\))/g, (_, a, words, z) => blank(a) + words + blank(z))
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
