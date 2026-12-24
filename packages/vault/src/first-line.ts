import { fenceTracker, plain, splitNote } from "./text.ts";

/** Obsidian comments (`%% … %%`) and HTML comments removed, code left alone. An unclosed one runs to the end. */
function withoutComments(text: string): string {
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

/** The first words a note says, on one line: no properties, headings, pictures, comments or code. */
export function firstLine(text: string): string {
  const { lines, bodyStart } = splitNote(text);
  const fenced = fenceTracker();
  for (const line of withoutComments(lines.slice(bodyStart).join("\n")).split("\n")) {
    if (fenced(line) || /^\s*(#{1,6}\s|#{1,6}$|([-*_]\s*){3,}$|!\[[^\n]*[\])]\s*$)/.test(line)) continue;
    const words = plain(
      line
        .replace(/^\s*(?:>\s?)+(?:\[![^\]]*\][-+]?)?/, "")
        .replace(/^\s*(?:[-*+]|\d+[.)])(?:\s+|$)(?:\[.\](?:\s+|$))?/, "")
        .replace(/==(?=\S)(.+?)(?<=\S)==/g, "$1"),
    );
    if (/[\p{L}\p{N}]/u.test(words)) return words;
  }
  return "";
}
