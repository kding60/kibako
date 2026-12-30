// A callout in a note's lines: a quote whose first line says what it is, as in "> [!note]- Title".
import { lettersBefore, placeIn } from "./caret.ts";
import { tableAt } from "./table.ts";

const HEAD = /^>[ \t]*\[![^\]]+\][+-]?(?:\s|$)/;
/** What ends a quote when it comes right under it. Other words go on in it. */
const APART = /^(?:\s*$|#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|`{3}|~{3}|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;

/** How many lines from this one on are a callout; 0: it is none. */
export function calloutAt(lines: readonly string[], n: number): number {
  if (!HEAD.test(lines[n] ?? "") || lines[n - 1]?.startsWith(">")) return 0;
  let end = n + 1;
  while (end < lines.length) {
    const line = lines[end] ?? "";
    // Under an empty line of the quote no words go on.
    if (
      !line.startsWith(">") &&
      (APART.test(line) || tableAt(lines, end) > 0 || /^[>\s]*$/.test(lines[end - 1] ?? ""))
    )
      break;
    end += 1;
  }
  return end - n;
}

/** The place in a callout's words that was pressed where it is drawn. */
export function placeInCallout(
  el: HTMLElement,
  words: string,
  { clientX, clientY }: Pick<MouseEvent, "clientX" | "clientY">,
): number {
  const spot = lettersBefore(el, clientX, clientY);
  return spot ? placeIn(words, spot) : words.length;
}
