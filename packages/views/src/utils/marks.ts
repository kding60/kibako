// What is different between two versions of some lines of markdown, as markdown again: what went in <del>, what is
// new in <ins>, so that it can be read where it stands.
import { fenceTracker } from "@core/vault/view";
import { calloutAt } from "./callout.ts";
import { tableAt } from "./table.ts";

type Is = "kept" | "gone" | "new";
export interface Run {
  is: Is;
  parts: string[];
}

/** So many comparisons at most: what differs more than that is shown as a whole. */
const ENOUGH = 1_000_000;

/** The fewest parts that went and came. What went stands before what came in its place. */
export function diff(before: readonly string[], after: readonly string[]): Run[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  const room = Math.min(before.length, after.length) - start;
  while (end < room && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);

  const runs: Run[] = [];
  const add = (is: Is, ...parts: string[]) => {
    const last = runs.at(-1);
    if (parts.length === 0) return;
    if (last?.is === is) last.parts.push(...parts);
    else runs.push({ is, parts });
  };
  add("kept", ...before.slice(0, start));
  if (a.length * b.length > ENOUGH) {
    add("gone", ...a);
    add("new", ...b);
  } else {
    // How many parts the rest of both still share, from each place on.
    const width = b.length + 1;
    const shared = new Uint32Array((a.length + 1) * width);
    const at = (i: number, j: number) => shared[i * width + j] ?? 0;
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        shared[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    let [i, j] = [0, 0];
    let came: string[] = [];
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        add("new", ...came);
        came = [];
        add("kept", a[i] ?? "");
        i += 1;
        j += 1;
      } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
        add("gone", a[i] ?? "");
        i += 1;
      } else {
        came.push(b[j] ?? "");
        j += 1;
      }
    }
    add("new", ...came);
  }
  add("kept", ...before.slice(before.length - end));
  return runs;
}

/** What a line starts with that is not words: quotes, a bullet or number, a box, the marks of a heading. */
const LEAD = /^\s*(?:>\s?)*(?:(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?|#{1,6}\s+)?/;
/** Words, and what loses its meaning when only a part of it is marked: code, links and words in bold. */
const WORDS =
  /(`+)[^`]+\1|!?\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)|(\*\*|__|~~|==)(?=\S).+?\2|(?<![\p{L}\p{N}])([*_])(?=\S)[^*_]+\3(?![\p{L}\p{N}])|\$[^$]+\$|<[^>]*>|https?:\/\/\S+|\s+|[\p{L}\p{N}]+(?:[.,:'’/-][\p{L}\p{N}]+)*|./gu;
const wordsIn = (text: string) => text.match(WORDS) ?? [];
const letters = (parts: readonly string[]) => parts.join("").replace(/\s/g, "").length;

const tagged = (tag: "del" | "ins", text: string) => {
  // Right inside them a space would keep marks such as ** from being read.
  const [, before = "", words = "", after = ""] = /^(\s*)(.*?)(\s*)$/s.exec(text) ?? [];
  return words === "" ? text : `${before}<${tag}>${words}</${tag}>${after}`;
};
const wholly = (tag: "del" | "ins", line: string) => {
  const lead = LEAD.exec(line)?.[0] ?? "";
  return lead + tagged(tag, line.slice(lead.length));
};

/** One line that became another, word by word; null when they share too little for that to be read. */
export function inWords(before: string, after: string): string | null {
  const [was, is] = [before, after].map((line) => LEAD.exec(line)?.[0] ?? "") as [string, string];
  // The steps after one that is new have other numbers, and nothing else is different.
  if (was.replace(/\d+/, "1") !== is.replace(/\d+/, "1")) return null;
  const runs = diff(wordsIn(before.slice(was.length)), wordsIn(after.slice(is.length)));
  const same = letters(runs.flatMap(({ is, parts }) => (is === "kept" ? parts : [])));
  if (same * 3 < Math.max(before.length - was.length, after.length - is.length)) return null;
  let line = is;
  let gone = "";
  let came = "";
  const flush = () => {
    line += tagged("del", gone) + tagged("ins", came);
    gone = "";
    came = "";
  };
  for (const [n, { is, parts }] of runs.entries()) {
    const text = parts.join("");
    if (is === "gone") gone += text;
    else if (is === "new") came += text;
    else if (text.trim() === "" && n > 0 && n < runs.length - 1) {
      // Several words in a row that are different are one change.
      gone += text;
      came += text;
    } else {
      flush();
      line += text;
    }
  }
  flush();
  return line;
}

/** Markdown in which single lines are marked, or a whole table or callout that went or is new. */
export type Piece =
  | { is: "marked" | "gone" | "new"; text: string }
  /** A block of code, without its fences when both have the same; "" when it was not there, or is not any more. */
  | { is: "code"; before: string; after: string; language: string };

/** What can keep the words after it, or around it, from being drawn. */
const HIDES = /%%|<!--|<(?!https?:|mailto:)[a-z/!?]|\[![^\]]*\]-/i;
/** What says more than is drawn of it: links, a formula, a character by its number. */
const SAYS_MORE =
  /!?\[[^\]]*\]\([^)\n]*\)?|!?\[[^\]]*\]\[[^\]]*\]|!?\[\[[^\]|]*\|[^\]]*\]\]|^\s*\[[^\]]+\]:.*|\$(?=\S)[^$\n]*\S\$|&#?\w+;/g;

/** Whether some of what is different can't be seen once it is drawn: where a link goes, or a comment. */
export function hasUnseen(before: string, after: string): boolean {
  const [a, b] = [before, after].map((text) => {
    const isCode = fenceTracker();
    return text.split(/\r?\n/).map((line) => ({ line, isCode: isCode(line) }));
  }) as [{ line: string; isCode: boolean }[], { line: string; isCode: boolean }[]];
  const mayHide = [...a, ...b].some(
    ({ line, isCode }) => !isCode && HIDES.test(line.replace(/`[^`]+`/g, "")),
  );
  const more = { gone: [] as string[], new: [] as string[] };
  let isMore = false;
  // Code is shown as it is written.
  const keys = [a, b].map((lines) =>
    lines.map(({ line, isCode }) => `${isCode ? "`" : " "}${line.trimEnd()}`),
  );
  for (const { is, parts } of diff(keys[0] ?? [], keys[1] ?? [])) {
    if (is === "kept") continue;
    const words = parts.filter((part) => !part.startsWith("`"));
    isMore ||= mayHide && words.length > 0;
    more[is].push(...words.flatMap((part) => part.slice(1).match(SAYS_MORE) ?? []));
  }
  return isMore || more.gone.join("\n") !== more.new.join("\n");
}

/** Each line, or the lines that only mean something together. */
function unitsOf(text: string): string[] {
  const lines = text.split("\n");
  const isCode = fenceTracker();
  const code = lines.map((line) => isCode(line));
  const units: string[] = [];
  for (let n = 0; n < lines.length; ) {
    let count = code[n] ? 1 : Math.max(tableAt(lines, n), calloutAt(lines, n), 1);
    if (code[n]) while (code[n + count]) count += 1;
    else if (lines[n]?.trim() === "$$") {
      const end = lines.indexOf("$$", n + 1);
      if (end > 0) count = end - n + 1;
    }
    units.push(lines.slice(n, n + count).join("\n"));
    n += count;
  }
  return units;
}

const isCode = (unit: string) => fenceTracker()(unit.split("\n")[0] ?? "");
const FENCE = /^\s*(`{3,}|~{3,})\s*(.*?)\s*$/;

/** What is different in a block of code. Its fences are left out when nothing about them is. */
function codeChange(before: string, after: string): Piece {
  const parts = [before, after].map((unit) => {
    const lines = unit.split("\n");
    const [, mark = "", info = ""] = FENCE.exec(lines[0] ?? "") ?? [];
    const end = lines.length > 1 && mark !== "" && lines.at(-1)?.trim() === mark;
    return { unit, info, isFenced: end, inside: lines.slice(1, -1).join("\n") };
  });
  const [a, b] = parts as [(typeof parts)[number], (typeof parts)[number]];
  const language = (b.info || a.info).split(/\s/)[0]?.toLowerCase() ?? "";
  // One that goes or comes as a whole says what it is in.
  const isPlain = a.isFenced && b.isFenced && a.info === b.info && a.inside !== b.inside;
  return { is: "code", before: isPlain ? a.inside : before, after: isPlain ? b.inside : after, language };
}

export function markedUp(before: string, after: string): Piece[] {
  const pieces: Piece[] = [];
  const put = (is: "marked" | "gone" | "new", text: string) => {
    const last = pieces.at(-1);
    if (is === "marked" && last?.is === "marked") last.text += `\n${text}`;
    else pieces.push({ is, text });
  };
  const isBlock = (unit: string) => unit.includes("\n") || /^[\s>]*(?:`{3,}|~{3,}|\$\$)/.test(unit);
  const whole = (is: "gone" | "new", units: readonly string[]) => {
    for (const unit of units)
      if (isCode(unit)) pieces.push(is === "gone" ? codeChange(unit, "") : codeChange("", unit));
      else if (isBlock(unit)) put(is, unit);
      else put("marked", wholly(is === "gone" ? "del" : "ins", unit));
  };
  const runs = diff(unitsOf(before), unitsOf(after));
  for (let n = 0; n < runs.length; n++) {
    const { is, parts } = runs[n] as Run;
    const next = runs[n + 1];
    if (is === "kept") put("marked", parts.join("\n"));
    else if (is === "gone" && next?.is === "new") {
      // Word by word for as long as each line is still to be known in what came; then what went, and what came.
      let pairs = 0;
      for (; pairs < Math.min(parts.length, next.parts.length); pairs++) {
        const [from = "", to = ""] = [parts[pairs], next.parts[pairs]];
        const line = isBlock(from) || isBlock(to) ? null : inWords(from, to);
        if (line === null) break;
        put("marked", line);
      }
      let [gone, came] = [parts.slice(pairs), next.parts.slice(pairs)];
      // The same block of code with other lines in it, also when the words around it are other ones.
      for (let at = gone.findIndex(isCode); at >= 0; at = gone.findIndex(isCode)) {
        const lines = new Set(
          gone[at]
            ?.split("\n")
            .slice(1, -1)
            .filter((line) => line.trim() !== ""),
        );
        const to = came.findIndex((unit) => isCode(unit) && unit.split("\n").some((line) => lines.has(line)));
        const isOnly = gone.filter(isCode).length === 1 && came.filter(isCode).length === 1;
        const other = to < 0 && isOnly ? came.findIndex(isCode) : to;
        if (other < 0) break;
        whole("gone", gone.slice(0, at));
        whole("new", came.slice(0, other));
        pieces.push(codeChange(gone[at] ?? "", came[other] ?? ""));
        [gone, came] = [gone.slice(at + 1), came.slice(other + 1)];
      }
      whole("gone", gone);
      whole("new", came);
      n += 1;
    } else whole(is, parts);
  }
  return pieces.filter((piece) => piece.is === "code" || piece.text.trim() !== "");
}
