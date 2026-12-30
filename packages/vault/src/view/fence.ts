// Which lines of a note are code.

/** What a line stands in: `> `, `- ` or `1. `, any number deep. */
const CONTAINERS = String.raw`(?:\s*(?:>|(?:[-*+]|\d{1,9}[.)])(?=\s)))*\s*`;
const OPENS = new RegExp(`^(${CONTAINERS})(\`{3,}(?=[^\`]*$)|~{3,})`);
const LIST_ITEM = new RegExp(`^${CONTAINERS}(?:[-*+]|\\d{1,9}[.)])\\s`);
const indentOf = (line: string) => line.length - line.trimStart().length;

/**
 * True on the lines of a ``` or ~~~ block, its fences included; call once per line, in order. A block
 * opened inside a list or quote also ends where that does. When unsure it says false: what is private
 * is taken out of anything that is not certainly code.
 */
export function fenceTracker(): (line: string) => boolean {
  let fence: { mark: string; quoted: boolean; inside: number } | null = null;
  let inList = false;
  return (line) => {
    if (fence) {
      const left = line.trim() !== "" && (fence.quoted ? !/^\s*>/.test(line) : indentOf(line) < fence.inside);
      if (!left) {
        const end = /^[\s>]*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
        if (end && end[0] === fence.mark[0] && end.length >= fence.mark.length) fence = null;
        return true;
      }
      fence = null;
    }
    const [, before = "", mark] = OPENS.exec(line) ?? [];
    // Four spaces in, outside a list, is a block of its own and not a fence.
    const opens = mark !== undefined && (inList || before.trim() !== "" || before.length < 4);
    if (LIST_ITEM.test(line)) inList = true;
    else if (/^\S/.test(line)) inList = false;
    if (!mark || !opens) return false;
    const inItem = /[-*+.)]\s*$/.test(before.trimEnd()) || (inList && before.length > 0);
    fence = { mark, quoted: before.includes(">"), inside: inItem ? Math.min(before.length, 2) : 0 };
    return true;
  };
}
