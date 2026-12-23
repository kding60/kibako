// A change an assistant wants to make to something that is already there: a small markdown file in
// `_suggestions/`, so it syncs with the vault and can be read anywhere. The person approves or rejects
// it in Obsidian. Approving looks for the same lines again, so an old suggestion never undoes newer work.
import type { EditResult } from "./note.ts";
import { slug, splitNote } from "./text.ts";
import { readProperties } from "./yaml.ts";

export const SUGGESTIONS_FOLDER = "_suggestions";

export interface Suggestion {
  /** The note's vault path. */
  note: string;
  /** The assistant's name, as its app gives it. */
  from: string;
  /** ISO time. */
  made: string;
  /** One line from the assistant. */
  why?: string;
  /** Whole lines of the note and what they should become; absent when the note should be deleted. */
  change?: { before: string; after: string };
}

function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function suggestionText(s: Suggestion): string {
  const head = [
    "---",
    `suggestion: ${s.change ? "change" : "delete"}`,
    `note: ${JSON.stringify(s.note)}`,
    `from: ${JSON.stringify(oneLine(s.from))}`,
    `made: ${JSON.stringify(s.made)}`,
    ...(s.why ? [`why: ${JSON.stringify(oneLine(s.why))}`] : []),
    "---",
  ];
  const body = s.change
    ? ["## Now", "", fenced(s.change.before), "", "## Suggested", "", fenced(s.change.after)]
    : ["Delete this note."];
  return `${[...head, "", ...body].join("\n")}\n`;
}

/** `2026-12-23-101500-weeknight-pad-thai`: sorts by time and says what it is about. */
export function suggestionPath(s: Suggestion, taken: (path: string) => boolean = () => false): string {
  const name = s.note.split("/").at(-1)?.replace(/\.md$/, "") ?? "note";
  const stamp = s.made.slice(0, 19).replace("T", "-").replaceAll(":", "");
  const base = `${SUGGESTIONS_FOLDER}/${stamp}-${slug(name).replaceAll("_", "-") || "note"}`;
  for (let n = 1; ; n++) {
    const path = `${base}${n > 1 ? `-${n}` : ""}.md`;
    if (!taken(path)) return path;
  }
}

function blockAfter(lines: string[], heading: string): string | null {
  const at = lines.indexOf(heading);
  if (at < 0) return null;
  const open = lines.findIndex((l, i) => i > at && /^`{3,}$/.test(l));
  if (open < 0) return null;
  const close = lines.findIndex((l, i) => i > open && l === lines[open]);
  return close < 0 ? null : lines.slice(open + 1, close).join("\n");
}

/** Null when the file is not a suggestion, or not one that can be applied. */
export function parseSuggestion(text: string): Suggestion | null {
  const { yaml, lines, bodyStart } = splitNote(text);
  const p = readProperties(yaml);
  if (!p || typeof p.note !== "string" || (p.suggestion !== "change" && p.suggestion !== "delete"))
    return null;
  // Only an ordinary note's path: a suggestion can't reach types, settings or anything outside the vault.
  if (!isNotePath(p.note)) return null;
  const base: Suggestion = {
    note: p.note,
    from: typeof p.from === "string" ? p.from : "An assistant",
    made: typeof p.made === "string" ? p.made : "",
    ...(typeof p.why === "string" ? { why: p.why } : {}),
  };
  if (p.suggestion === "delete") return base;
  const body = lines.slice(bodyStart);
  const before = blockAfter(body, "## Now");
  const after = before === null ? null : blockAfter(body.slice(afterBlock(body)), "## Suggested");
  return before === null || before === "" || after === null ? null : { ...base, change: { before, after } };
}

/** The line after the first fenced block, so a "## Suggested" inside it is not mistaken for ours. */
function afterBlock(lines: string[]): number {
  const open = lines.findIndex((l) => /^`{3,}$/.test(l));
  return lines.findIndex((l, i) => i > open && l === lines[open]) + 1;
}

export function isNotePath(path: string): boolean {
  const parts = path.split("/");
  return (
    path.endsWith(".md") &&
    !path.includes("\\") &&
    !parts[0]?.startsWith("_") &&
    parts.every((part) => part !== "" && !part.startsWith("."))
  );
}

/** Where `part` starts when it stands exactly once in `text`, on whole lines; -1 otherwise. */
function onlyLines(text: string, part: string): number {
  const found: number[] = [];
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
    const starts = at === 0 || text[at - 1] === "\n";
    const end = at + part.length;
    if (starts && (end === text.length || text[end] === "\n")) found.push(at);
  }
  return found.length === 1 ? (found[0] ?? -1) : -1;
}

/** The note with the suggested lines in place; refused when the lines it was about have changed since. */
export function applyChange(text: string, change: { before: string; after: string }): EditResult {
  const crlf = text.includes("\r\n");
  const plain = text.replaceAll("\r\n", "\n");
  const at = onlyLines(plain, change.before);
  if (at < 0)
    return {
      ok: false,
      message:
        "These lines have changed since this was suggested, so it no longer fits. Reject it, or edit the note yourself.",
    };
  const next = plain.slice(0, at) + change.after + plain.slice(at + change.before.length);
  return { ok: true, text: crlf ? next.replaceAll("\n", "\r\n") : next };
}

/** The smallest run of whole lines that turns `before` into `after`, and that `before` holds only once. */
export function changedLines(before: string, after: string): { before: string; after: string } {
  const a = before.replaceAll("\r\n", "\n").split("\n");
  const b = after.replaceAll("\r\n", "\n").split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  for (;;) {
    const part = a.slice(start, a.length - end).join("\n");
    const whole = start === 0 && end === 0;
    if (whole || (part.trim() !== "" && onlyLines(a.join("\n"), part) >= 0))
      return { before: part, after: b.slice(start, b.length - end).join("\n") };
    // Take in a neighbouring line: more context to find the place again by.
    if (start > 0) start -= 1;
    else end -= 1;
  }
}
