// An ordinary note as the parts its own headings make, for reading it back somewhere else.
import { withoutComments } from "./first-line.ts";
import { plain, splitNote } from "./text.ts";
import { fenceTracker } from "./view/fence.ts";

export interface Part {
  /** null for what stands above the first heading. */
  heading: string | null;
  text: string;
}

/** A heading's words as they are compared and shown: "Learnings:" and "**Learnings**" are "Learnings". */
export const headingWords = (heading: string): string => plain(heading).replace(/:$/, "");

/** Somebody wrote something here: not only headings, rules, comments, empty bullets and empty checkboxes. */
const says = (lines: readonly string[]): boolean =>
  withoutComments(lines.join("\n"))
    .split("\n")
    .some(
      (line) =>
        !/^\s*(?:([-*_]\s*){3,}|#{1,6}(?:\s.*)?)$/.test(line) &&
        line.replace(/^\s*(?:>\s?)*\s*(?:(?:[-*+]|\d+[.)])(?:\s+|$)(?:\[.\](?:\s+|$))?)?/, "").trim() !== "",
    );

/** The headings that are really headings: not in code, nor in a comment that goes on over lines. */
function headingsIn(lines: readonly string[]): { at: number; level: number; words: string }[] {
  const fenced = fenceTracker();
  const found: { at: number; level: number; words: string }[] = [];
  let hidden = -1;
  lines.forEach((line, at) => {
    if (fenced(line) || at <= hidden) return;
    const mark = /^\s*(%%|<!--)/.exec(line)?.[1];
    const end = mark === "%%" ? "%%" : "-->";
    // One that never ends is only a mark somebody wrote, and hides no heading.
    if (mark && !line.slice(line.indexOf(mark) + mark.length).includes(end))
      hidden = lines.findIndex((later, i) => i > at && later.includes(end));
    const [, marks, words] = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) ?? [];
    if (marks && words) found.push({ at, level: marks.length, words: headingWords(words) });
  });
  return found;
}

/**
 * What the note says under each `#` and `##` heading, comments included as they stand. A heading with nothing
 * under it, as in a new note, is left out, and so is a smaller one inside a part.
 */
export function partsOf(text: string): Part[] {
  const { lines: all, bodyStart } = splitNote(text);
  const lines = all.slice(bodyStart);
  const headings = headingsIn(lines);
  const next = (from: number, level: number) =>
    headings.find((h) => h.at > from && h.level <= level)?.at ?? lines.length;
  const empty = new Set(
    headings.flatMap(({ at, level }) => {
      const end = next(at, level);
      if (level < 3 || says(lines.slice(at + 1, end))) return [];
      return Array.from({ length: end - at }, (_, i) => at + i);
    }),
  );
  return [{ at: -1, level: 2, words: null }, ...headings.filter((h) => h.level < 3)].flatMap(
    ({ at, words }) => {
      const from = at + 1;
      const own = lines.slice(from, next(at, 2)).filter((_, i) => !empty.has(from + i));
      if (!says(own)) return [];
      return [{ heading: words, text: own.join("\n").replace(/^(?:[^\S\n]*\n)+|\s+$/g, "") }];
    },
  );
}

/** The start of it that fits, in whole lines where it can be; `cut` says there is more. */
export function startOf(
  text: string,
  most: { lines: number; letters: number },
): { text: string; cut: boolean } {
  const fenced = fenceTracker();
  const kept: string[] = [];
  let letters = 0;
  /** Where a block of code that is still open begins. */
  let block: number | null = null;
  for (const line of text.split("\n")) {
    const code = fenced(line);
    if (!code) block = null;
    if (kept.length >= most.lines || letters + line.length > most.letters) {
      const blank = (lines: string[]) => lines.every((l) => l.trim() === "");
      // Half a block of code would take the page after it along: it is left out, or closed when it is all there is.
      if (block !== null && !blank(kept.slice(0, block))) kept.length = block;
      else if (block !== null) kept.push(/^[\s>]*(?:`{3,}|~{3,})/.exec(kept[block] ?? "")?.[0] ?? "");
      else if (blank(kept)) kept.push(words(line, most.letters));
      return { text: kept.join("\n").trimEnd(), cut: true };
    }
    if (code) block ??= kept.length;
    kept.push(line);
    letters += line.length;
  }
  return { text, cut: false };
}

/** The start of one long line, without half a word or half a link, and with its marks closed. */
function words(line: string, letters: number): string {
  let start = line.slice(0, letters);
  start = start.slice(0, Math.max(start.lastIndexOf(" "), 0)) || start;
  start = start.replace(/!?\[\[[^\]]*\]?$|!?\[[^\]]*(?:\]\([^)]*)?$/, "").trimEnd();
  for (const mark of ["`", "**", "=="]) if (start.split(mark).length % 2 === 0) start += mark;
  return `${start}…`;
}
