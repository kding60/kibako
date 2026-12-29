// Where in the lines of a table the person pressed, going by its cells as they are drawn.
import { lettersBefore, placeIn } from "./caret.ts";

const RULE = /^[\s>]*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const isRow = (text: string) => text.indexOf("|", 1) > 0;
const isBarred = (text: string) => /^[\s>]*\|/.test(text);

/** How many lines from this one on are a table; 0: it is no table. */
export function tableAt(lines: readonly string[], n: number): number {
  const head = lines[n] ?? "";
  const rule = lines[n + 1] ?? "";
  if (!isRow(head) || !isRow(rule) || !RULE.test(rule)) return 0;
  let end = n;
  while (end < lines.length && isRow(lines[end] ?? "") && isBarred(lines[end] ?? "") === isBarred(head))
    end += 1;
  return end - n > 1 ? end - n : 0;
}

/** Where the words of each cell are in a line of a table. */
function cellsOf(row: string): { from: number; words: string }[] {
  const cells: { from: number; words: string }[] = [];
  let from = /^[\s>]*\|?/.exec(row)?.[0].length ?? 0;
  for (const [cell] of row.slice(from).matchAll(/(?:\\.|[^|\\]|\\$)*(?:\||$)/g)) {
    // After its last line there is only the end of the row.
    if (cells.length > 0 && (cell === "" || (isBarred(row) && cell.trim() === ""))) break;
    const inner = cell.endsWith("|") ? cell.slice(0, -1) : cell;
    const words = inner.trim();
    // In an empty one, after its first space.
    const before = words === "" ? Math.min(inner.length, 1) : inner.search(/\S/);
    cells.push({ from: from + before, words });
    from += cell.length;
  }
  return cells;
}

/** The place in a table's words that was pressed where it is drawn: always in the cell that was pressed. */
export function placeInTable(
  el: Element,
  words: string,
  { target, clientX, clientY }: Pick<MouseEvent, "target" | "clientX" | "clientY">,
): number {
  const rows = [...el.querySelectorAll("tr")];
  const cell = (target as Element).closest<HTMLTableCellElement>("td, th");
  const beside = rows.findIndex((row) => row.getBoundingClientRect().bottom >= clientY);
  const index = cell ? rows.findIndex((row) => row.contains(cell)) : beside < 0 ? rows.length - 1 : beside;
  const lines = words.split("\n");
  // The line under the headings is not a row where it is drawn.
  const line = index > 0 ? index + 1 : 0;
  const start = lines.slice(0, line).reduce((sum, { length }) => sum + length + 1, 0);
  const cells = cellsOf(lines[line] ?? "");
  const own = (cell && cells[cell.cellIndex]) ?? cells.at(-1);
  if (!own) return start;
  const spot = cell && lettersBefore(cell, clientX, clientY);
  return start + own.from + (spot ? placeIn(own.words, spot) : own.words.length);
}

/** The same in a whole section; null when no table was pressed, or it can't be said which one it is in the words. */
export function placeInTables(
  root: Element,
  source: string,
  event: Pick<MouseEvent, "target" | "clientX" | "clientY">,
): number | null {
  const table = (event.target as Element).closest("table");
  if (!table || !root.contains(table)) return null;
  const lines = source.split("\n");
  const starts: number[] = [];
  for (let n = 0, from = 0; n < lines.length; ) {
    const rows = tableAt(lines, n);
    if (rows > 0) starts.push(from);
    for (const end = n + Math.max(rows, 1); n < end; n++) from += (lines[n] ?? "").length + 1;
  }
  const drawn = [...root.querySelectorAll("table")];
  const start = starts[drawn.indexOf(table)];
  // One in a block of code is not drawn, one in another note that is shown here is not in the words.
  if (start === undefined || starts.length !== drawn.length) return null;
  return start + placeInTable(table, source.slice(start), event);
}
