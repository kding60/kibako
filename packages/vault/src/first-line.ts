import { plain, splitNote } from "./text.ts";
import { fenceTracker } from "./view/fence.ts";

/** Obsidian comments (`%% … %%`) and HTML comments removed, code left alone. An unclosed one runs to the end. */
export function withoutComments(text: string): string {
  const fenced = fenceTracker();
  let open: "%%" | "-->" | null = null;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (open === null && fenced(line)) {
      out.push(line);
      continue;
    }
    let rest = line;
    let kept = "";
    let touched = open !== null;
    while (rest !== "") {
      if (open !== null) {
        const end = rest.indexOf(open);
        if (end < 0) break;
        rest = rest.slice(end + open.length);
        open = null;
        continue;
      }
      const m = /%%|<!--/.exec(rest);
      if (!m) {
        kept += rest;
        break;
      }
      touched = true;
      kept += rest.slice(0, m.index);
      rest = rest.slice(m.index + m[0].length);
      open = m[0] === "%%" ? "%%" : "-->";
    }
    if (!touched || kept.trim() !== "") out.push(touched ? kept.trimEnd() : line);
  }
  return out.join("\n");
}

/** A line's words without what it stands in (quote, bullet, checkbox) or its marks. */
const wordsOf = (line: string): string =>
  plain(
    line
      .replace(/^\s*(?:>\s?)+(?:\[![^\]]*\][-+]?)?/, "")
      .replace(/^\s*(?:[-*+]|\d+[.)])(?:\s+|$)(?:\[.\](?:\s+|$))?/, "")
      .replace(/==(?=\S)(.+?)(?<=\S)==/g, "$1"),
  );

/** Stands where the link was until the words around it are chosen; a character no font or keyboard has. */
const HERE = "\uE0FF";
/** How far into the words a link may be before they start nearer to it. */
const NEAR = 90;
const LONGEST = 300;

/**
 * What a line says about the note it links to; "" when the link is all there is. `link` is the link as
 * written. "- [[Priya]]: it's for her" says "It's for her", and a long paragraph starts near the link.
 */
export function wordsAround(line: string, link: string): string {
  const at = line.indexOf(link);
  if (at < 0) return "";
  const marked = withoutComments(line.slice(0, at) + HERE + line.slice(at));
  const row = /^\s*\|/.test(marked);
  const text = wordsOf(marked.replace(/^\s*#{1,6}\s/, ""));
  const cells = row
    ? text
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(", ")
    : text;
  const name = plain(link);
  const [before = "", rest = ""] = cells.split(HERE);
  if (before.trim() === "") {
    const after = rest.startsWith(name) ? rest.slice(name.length) : rest;
    if (!/[\p{L}\p{N}]/u.test(after)) return "";
    const said = /^\s*(?::|[-–—]\s)\s*(.+)$/u.exec(after)?.[1];
    if (said) return shortened(said.charAt(0).toUpperCase() + said.slice(1));
  }
  return shortened(nearEnd(before) + rest);
}

/** Ends at a word, and says that there was more. */
const shortened = (text: string) =>
  text.length <= LONGEST ? text : `${text.slice(0, LONGEST - 1).replace(/\s+\S{0,20}$/, "")}…`;

/** The end of the words before a link: all of them, or from the last sentence or word that is near enough. */
function nearEnd(before: string): string {
  if (before.length <= NEAR) return before;
  const near = before.slice(-NEAR);
  const sentence = /[.!?]\s+(?!.*[.!?]\s)/.exec(near);
  if (sentence) return near.slice(sentence.index + sentence[0].length);
  return `…${near.slice(near.indexOf(" ") + 1)}`;
}

/** The first words a note says, on one line: no properties, headings, pictures, comments or code. */
export function firstLine(text: string): string {
  const { lines, bodyStart } = splitNote(text);
  for (const line of proseLines(lines.slice(bodyStart).join("\n"))) {
    const words = wordsOf(line);
    if (/[\p{L}\p{N}]/u.test(words)) return words;
  }
  return "";
}

/** ~~Struck~~ and _slanted_ words; what is code or an address is matched first, to be left as it is. */
const SOFT_MARKS =
  /`[^`]*`|https?:\/\/\S+|~~(?=\S)(.+?)(?<=\S)~~|(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu;
/** Far more of a line than a card has room for: a pasted wall of text must not make a card slow. */
const READ = 1000;

/** The start of a piece of prose as a card shows it: its words, a line each, until there are enough. */
export function firstWords(prose: string): string {
  const kept: string[] = [];
  let length = 0;
  for (const line of proseLines(prose)) {
    const softened = line
      .slice(0, READ)
      .replace(SOFT_MARKS, (all, struck?: string, slanted?: string) => struck ?? slanted ?? all);
    const words = wordsOf(softened);
    // Stars and emoji can be all somebody says.
    if (!/[\p{L}\p{N}\p{So}]/u.test(words)) continue;
    kept.push(words);
    length += words.length;
    if (length >= LONGEST) break;
  }
  return kept.join("\n");
}

/** The lines that can hold words: no headings, rules, pictures, comments or code. */
function* proseLines(prose: string): Generator<string> {
  const fenced = fenceTracker();
  for (const line of withoutComments(prose).split("\n")) {
    if (fenced(line) || /^\s*(#{1,6}\s|#{1,6}$|([-*_]\s*){3,}$|!\[[^\n]*[\])]\s*$)/.test(line)) continue;
    yield line;
  }
}
