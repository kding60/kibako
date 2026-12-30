// Callouts stay open or closed as the person left them: they are drawn again whenever something near them is written.
import { fenceTracker } from "@core/vault";

/** By note and by what the callout says, with all in it: whether it is closed. Until Obsidian is. */
const left = new Map<string, boolean>();
/** The same for what they said before they were written in, for when that is undone. */
const earlier = new Map<string, boolean>();
const MOST = 200;
const FOLDS = /^((?:\s*>)+)(\s*\[![^\]]+\])([+-])(?=\s|$)/;
const deepOf = (line: string) => /^(?:\s*>)*/.exec(line)?.[0].match(/>/g)?.length ?? 0;

/** The lines that start a callout that opens and closes, and the name each is known by. */
function foldsIn(lines: string[], path: string): { line: number; name: string }[] {
  const fenced = fenceTracker();
  return lines.flatMap((text, line) => {
    const sign = fenced(text) ? null : FOLDS.exec(text);
    if (!sign) return [];
    const deep = deepOf(sign[1] ?? "");
    // Only the first line of a quote says that it is a callout.
    if (deepOf(lines[line - 1] ?? "") >= deep) return [];
    let end = line + 1;
    while (end < lines.length && deepOf(lines[end] ?? "") >= deep) end += 1;
    return [
      {
        line,
        name: `${path}\n${lines
          .slice(line, end)
          .map((l) => l.trimEnd())
          .join("\n")}`,
      },
    ];
  });
}

/** The markdown with each callout open or closed the way it was left, and the names of those that can be. */
export function refold(words: string, path: string): { words: string; names: string[] } {
  const lines = words.split("\n");
  const folds = foldsIn(lines, path);
  for (const { line, name } of folds) {
    const isClosed = left.get(name) ?? earlier.get(name);
    if (isClosed !== undefined)
      lines[line] = (lines[line] as string).replace(FOLDS, `$1$2${isClosed ? "-" : "+"}`);
  }
  return { words: lines.join("\n"), names: folds.map(({ name }) => name) };
}

/** A callout that is written in says something else at every key, and is still the same one. */
export function carryFolds(path: string, was: string, is: string): void {
  const before = foldsIn(was.split("\n"), path);
  const after = foldsIn(is.split("\n"), path);
  // With one more or less in it, only the callout itself is known to be the same.
  const isSame = before.length === after.length;
  if (!isSame && (before[0]?.line !== 0 || after[0]?.line !== 0)) return;
  (isSame ? after : after.slice(0, 1)).forEach(({ name }, i) => {
    const old = before[i]?.name ?? "";
    const isClosed = left.get(old) ?? earlier.get(old);
    if (isClosed === undefined || name === old) return;
    left.set(name, isClosed);
    left.delete(old);
    earlier.delete(old);
    earlier.set(old, isClosed);
  });
  for (const name of earlier.keys()) {
    if (earlier.size <= MOST) break;
    earlier.delete(name);
  }
}

/** Remembers what the person opens and closes there; the way to stop. */
export function keepFolds(el: HTMLElement, names: string[]): () => void {
  const onClick = ({ target }: MouseEvent) => {
    const callout = (target as Element).closest(".callout-title")?.parentElement;
    if (!callout) return;
    // Not those of another note that is shown here.
    const all = [...el.querySelectorAll(".callout.is-collapsible")].filter(
      (c) => !c.parentElement?.closest(".internal-embed"),
    );
    const name = all.length === names.length ? names[all.indexOf(callout)] : undefined;
    // Obsidian opens it a moment after the press.
    if (name !== undefined) setTimeout(() => left.set(name, callout.classList.contains("is-collapsed")));
  };
  el.addEventListener("click", onClick);
  return () => el.removeEventListener("click", onClick);
}
