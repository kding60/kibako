// What is different between two versions of some lines, line by line and word by word, as they are written.
import type { ColourRun } from "../host.ts";
import { diff, type Run } from "./marks.ts";

export interface ChangedRow {
  is: Run["is"];
  text: string;
  /** Which line it is: of the lines before when it goes, of those after otherwise. */
  at: number;
  /** Where its words are other than in the line it takes the place of, or that takes its place. */
  words: [from: number, to: number][];
}

const PARTS = /[\p{L}\p{N}_]+|\s+|./gu;
const lettersOf = (parts: readonly string[]) => parts.join("").replace(/\s/g, "").length;

/** Where each of two lines is different from the other; null when they have too little in common to say. */
function wordsApart(before: string, after: string): [ChangedRow["words"], ChangedRow["words"]] | null {
  const runs = diff(before.match(PARTS) ?? [], after.match(PARTS) ?? []);
  const same = lettersOf(runs.flatMap(({ is, parts }) => (is === "kept" ? parts : [])));
  if (same * 2 < Math.max(lettersOf([before]), lettersOf([after]))) return null;
  const apart = { gone: [] as ChangedRow["words"], new: [] as ChangedRow["words"] };
  const at = { gone: 0, new: 0 };
  for (const { is, parts } of runs) {
    const { length } = parts.join("");
    if (is === "kept") {
      at.gone += length;
      at.new += length;
      continue;
    }
    apart[is].push([at[is], at[is] + length]);
    at[is] += length;
  }
  return [apart.gone, apart.new];
}

/** Lines that stay and have no use but to say where the change is: so many on each side of it. */
const AROUND = 1;

/** Each line of both versions once; null where lines that stay are left out, which only happens when `brief`. */
export function changedRows(before: string, after: string, brief = false): (ChangedRow | null)[] {
  const linesOf = (text: string) => (text === "" ? [] : text.split("\n"));
  const runs = diff(linesOf(before), linesOf(after));
  const at = { gone: 0, new: 0 };
  return runs.flatMap(({ is, parts }, n): (ChangedRow | null)[] => {
    const rows = parts.map((text, i): ChangedRow => {
      const start = is === "gone" ? at.gone : at.new;
      return { is, text, at: start + i, words: [] };
    });
    if (is !== "new") at.gone += parts.length;
    if (is !== "gone") at.new += parts.length;
    const other = is === "gone" ? runs[n + 1] : runs[n - 1];
    if (is !== "kept" && other && other.is !== "kept")
      rows.forEach((row, i) => {
        const line = other.parts[i];
        if (line === undefined) return;
        row.words = (is === "gone" ? wordsApart(row.text, line)?.[0] : wordsApart(line, row.text)?.[1]) ?? [];
      });
    if (is !== "kept" || !brief) return rows;
    const isFirst = n === 0;
    const isLast = n === runs.length - 1;
    const head = isFirst ? [] : rows.slice(0, AROUND);
    const tail = isLast ? [] : rows.slice(-AROUND);
    // A mark in the place of a single line would save nothing.
    if (rows.length <= head.length + tail.length + 1) return rows;
    return [...head, ...(isFirst || isLast ? [] : [null]), ...tail];
  });
}

export interface RowPiece {
  from: number;
  text: string;
  colour: string | undefined;
  isChanged: boolean;
}

/** A line in pieces that each look the same all through. */
export function piecesOf({ text, words }: ChangedRow, colours: readonly ColourRun[]): RowPiece[] {
  const ends = [...words, ...colours.map(([from, to]) => [from, to])].flat();
  const cuts = [...new Set([0, ...ends.filter((at) => at > 0 && at < text.length)])].sort((a, b) => a - b);
  const within = (at: number) => (run: readonly [number, number, ...unknown[]]) =>
    run[0] <= at && at < run[1];
  return cuts.map((from, n) => ({
    from,
    text: text.slice(from, cuts[n + 1]),
    // One inside another comes after it.
    colour: colours.filter(within(from)).at(-1)?.[2],
    isChanged: words.some(within(from)),
  }));
}

/** Both without the space that all their lines start with. */
export function dedented(before: string, after: string): [string, string] {
  const lines = [before, after].map((text) => text.split("\n"));
  const indents = lines
    .flat()
    .filter((line) => line.trim() !== "")
    .map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0);
  const indent = indents.length === 0 ? 0 : Math.min(...indents);
  return lines.map((all) => all.map((line) => line.slice(indent)).join("\n")) as [string, string];
}
