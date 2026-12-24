import { withoutComments } from "./public.ts";
import { fenceTracker, plain, splitNote } from "./text.ts";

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
