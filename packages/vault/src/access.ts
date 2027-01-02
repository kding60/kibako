// What an assistant that reaches the vault through a server may do to a note on its own. Adding is
// fine; anything that changes or removes what is there waits as a suggestion for the person, unless they
// let this assistant make changes itself. One choice is theirs alone: what every assistant is told.
import { sameValue } from "./equal.ts";
import { ARCHIVED_PROPERTY, imageTarget, noteTypeOf, parseNote } from "./note.ts";
import { splitNote } from "./text.ts";
import type { VaultType } from "./type-file.ts";
import { fenceTracker } from "./view/fence.ts";
import { readProperties } from "./yaml.ts";

export type Verdict =
  /** `changes`: not only an addition. */
  | { kind: "apply"; changes?: true }
  | { kind: "suggest"; because: string }
  | { kind: "refuse"; message: string };

const empty = (v: unknown) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** Every item of `before` is still in `after`, in the same order. */
function keepsAll(before: readonly unknown[], after: readonly unknown[]): boolean {
  let at = 0;
  for (const item of after) if (at < before.length && sameValue(before[at], item)) at += 1;
  return at === before.length;
}

function keeps(before: unknown, after: unknown): boolean {
  if (empty(before)) return true;
  if (Array.isArray(before)) return Array.isArray(after) && keepsAll(before, after);
  return sameValue(before, after);
}

/** A list item with nothing in it yet, as a new note has. */
const BLANK_ITEM = /^\s*(?:[-*+]|\d+[.)])(?:\s+\[.\])?\s*$/;
/** Lines that can hide or swallow the text around them. */
const HIDES = /%%|<!--|-->|^\s*(?:(?:[-*+>]|\d+[.)])\s*)*(?:`{3,}|~{3,}|<(?!https?:|mailto:)[a-z/!?])/i;

const HEADING = /^ {0,3}(#{1,6})\s/;
const ITEM = /^(?:[-*+]|\d+[.)])\s/;
/** Turns the line above it into a heading or a table. */
const UNDERLINES = /^[\s>|:=-]*[=-][\s>|:=-]*$/;

/** Each line that is not empty, with the headings and the list items it stands under. */
function inPlace(lines: readonly string[]): string[] {
  const isCode = fenceTracker();
  let headings: { level: number; line: string }[] = [];
  let above: { indent: number; line: string }[] = [];
  return lines.flatMap((line) => {
    const level = isCode(line) ? undefined : HEADING.exec(line)?.[1]?.length;
    if (line.trim() === "") return [];
    if (level !== undefined) {
      headings = headings.filter((h) => h.level < level);
      above = [];
    }
    const indent = (/^\s*/.exec(line)?.[0] ?? "").replaceAll("\t", "    ").length;
    above = above.filter((a) => a.indent < indent);
    const place = [...headings, ...above, { line }].map((one) => one.line).join("\n");
    if (level !== undefined) headings.push({ level, line });
    else above.push({ indent, line });
    return [place];
  });
}

/**
 * Whether whole lines were put in at one place, where they leave what is around them as it is. For a note without
 * a type, which has no fields and sections to compare: when in doubt it says no, and the person is asked.
 */
function isPutIn(before: readonly string[], after: readonly string[]): boolean {
  const count = after.length - before.length;
  let at = 0;
  while (at < before.length && before[at] === after[at]) at += 1;
  if (count < 0 || before.slice(at).some((line, i) => line !== after[at + count + i])) return false;
  const added = after.slice(at, at + count);
  if (added.some((line) => HIDES.test(line) || line.includes("$$"))) return false;
  const isEmpty = (line: string | undefined) => line === undefined || line.trim() === "";
  const [above, first, last, below = ""] = [before[at - 1], added[0], added.at(-1), before[at]];
  if (!isEmpty(above) && !isEmpty(first) && UNDERLINES.test(first ?? "")) return false;
  // What follows could become part of what was added, or lose what it was part of.
  const standsAlone =
    isEmpty(below) ||
    HEADING.test(below) ||
    (ITEM.test(below) && /^(?:\s+\S|[-*+]\s|\d+[.)]\s)/.test(last ?? "")) ||
    (isEmpty(above) && isEmpty(last));
  return standsAlone && keepsAll(inPlace(before), inPlace(after));
}

/**
 * True when `after` is `before` with things added: every line, property and list item is still there. `type` is
 * null for a note without one.
 */
export function isAddition(type: VaultType | null, before: string, after: string): boolean {
  const a = splitNote(before);
  const b = splitNote(after);
  const old = readProperties(a.yaml);
  const next = readProperties(b.yaml);
  if (old === null || next === null) return false;
  if (!Object.entries(old).every(([key, value]) => keeps(value, next[key]))) return false;
  // Without a title a note is called after its file, so giving it one renames it.
  if (empty(old.title) && !empty(next.title)) return false;
  const comments = (yaml: string | null) => (yaml ?? "").split("\n").filter((l) => /(^|\s)#/.test(l));
  if (!keepsAll(comments(a.yaml), comments(b.yaml))) return false;

  if (type === null) return isPutIn(a.lines.slice(a.bodyStart), b.lines.slice(b.bodyStart));
  const body = (n: typeof a) =>
    n.lines
      .slice(n.bodyStart)
      .map((l) => l.trimEnd())
      .filter((l) => l !== "" && !BLANK_ITEM.test(l));
  const oldLines = body(a);
  const newLines = body(b);
  if (!keepsAll(oldLines, newLines)) return false;
  const left = [...oldLines];
  for (const line of newLines) {
    const at = left.indexOf(line);
    if (at >= 0) left.splice(at, 1);
    else if (HIDES.test(line)) return false;
  }

  // A new heading or indent can move lines that are still there into another section.
  const was = parseNote(type, before, { fileName: "" }).data;
  const is = parseNote(type, after, { fileName: "" }).data;
  return Object.entries(was).every(([key, value]) =>
    typeof value === "string" && type.sections.some((s) => s.key === key)
      ? String(is[key] ?? "").includes(value)
      : keeps(value, is[key]),
  );
}

/**
 * A picture markdown loads, and a tag with an attribute that can load something. An address can also be written
 * with escapes (`https:\/\/`, `&#47;`) or a slash less.
 */
const LOADS =
  /!\[[^\]]*\]\(\s*<?\s*(?=\/\/|[^\s)>]*[:\\&])[^\s)>]*|!\[(?!\[)[^\]]*\](?!\()|<[a-z][\w:-]*[\s/][^>]*\b(?:src|srcset|href|style|poster|data|background)\s*=[^>]*/gi;

/**
 * Whether showing `after` loads something from the web that `before` did not. The address itself can carry words
 * out of other notes, to whoever wrote what the assistant has just read. `pictures` are the properties that hold one.
 */
export function loadsMore(pictures: readonly string[], before: string | null, after: string): boolean {
  const loaded = (text: string) => [
    ...(text.match(LOADS) ?? []),
    ...pictures
      .map((key) => imageTarget(readProperties(splitNote(text).yaml)?.[key]) ?? "")
      .filter((target) => target.includes("//")),
  ];
  const had = new Set(loaded(before ?? ""));
  return loaded(after).some((one) => !had.has(one));
}

/**
 * `text`, part of a note that now reads `before`, with each picture that would be loaded anew as a link or as words
 * instead: what is still to be approved is shown without loading it.
 */
export function withoutLoading(before: string, text: string): string {
  const had = new Set(before.match(LOADS) ?? []);
  for (let now = text; ; ) {
    // As entities they can't be read as markdown again, whatever stands before them.
    const next = now.replace(LOADS, (one) =>
      had.has(one) ? one : `${one.startsWith("!") ? "&#33;" : "&lt;"}${one.slice(1)}`,
    );
    if (next === now) return now;
    now = next;
  }
}

/** Properties only the person sets: the type's pin checkboxes. */
export const ownKeys = (type: VaultType): string[] => type.fields.filter((f) => f.pin).map((f) => f.key);

export const pictureKeys = (type: VaultType): string[] =>
  type.fields.filter((f) => f.type === "image").map((f) => f.key);

/** What `kibako` says, when a note without a type is to stay one; null when that is all right. */
function staysOrdinary(before: string | null, after: string): string | null {
  const named = (text: string) => noteTypeOf(text) ?? readProperties(splitNote(text).yaml)?.kibako ?? null;
  if (before !== null && named(before) !== null)
    return "This note names a type that can't be read. Leave it as it is until the user has fixed that.";
  return named(after) === null
    ? null
    : 'Leave out "kibako": the user turns a note into one with a type, in Obsidian.';
}

/** The body had words, and now has none but its headings. */
function isEmptied(before: string, after: string): boolean {
  const hasWords = (text: string) => {
    const { lines, bodyStart } = splitNote(text);
    return lines.slice(bodyStart).some((l) => l.trim() !== "" && !HEADING.test(l) && !BLANK_ITEM.test(l));
  };
  return after.trim() === "" || (hasWords(before) && !hasWords(after));
}

/**
 * `before` is null for a new note, and `type` for a note without one. `own` are the properties only the person sets.
 * `direct`: the person lets this assistant change what is there without asking.
 */
export function judge(
  type: VaultType | null,
  before: string | null,
  after: string,
  own: readonly string[],
  direct = false,
): Verdict {
  const typed = type ? null : staysOrdinary(before, after);
  if (typed !== null) return { kind: "refuse", message: typed };
  const { yaml } = splitNote(after);
  const next = readProperties(yaml);
  // It was so before, and the person never had a reason to mend it.
  if (next === null && type === null && before !== null && splitNote(before).yaml === yaml)
    return { kind: "suggest", because: "the note's properties can't be read" };
  if (next === null)
    return { kind: "refuse", message: "The properties (between the two --- lines) are not valid yaml." };
  if (type && (noteTypeOf(after) !== type.id || next.kibako !== type.id))
    return { kind: "refuse", message: `Keep "kibako: ${type.id}" in the properties.` };
  const had = before === null ? {} : readProperties(splitNote(before).yaml);
  const old = had ?? {};
  for (const key of own) {
    const was = old[key] ?? false;
    const is = next[key] ?? false;
    if (!sameValue(was, is))
      return { kind: "refuse", message: `Only the user sets "${key}", in Obsidian. Leave it as it is.` };
  }
  if (before === null)
    return next[ARCHIVED_PROPERTY] === true
      ? { kind: "refuse", message: "Leave out archived: the user would not come across the new note." }
      : { kind: "apply" };
  // What they said, such as that every assistant is told this note, can't be known.
  if (had === null) return { kind: "suggest", because: "the note's properties can't be read" };
  // Nothing is lost, but the person would no longer come across it.
  const away = next[ARCHIVED_PROPERTY] === true;
  const moves = away !== (old[ARCHIVED_PROPERTY] === true);
  if (moves && !direct)
    return {
      kind: "suggest",
      because: away ? "it archives the note" : "it takes the note out of the archive",
    };
  // Also when it may change others: words that got in here would reach every later conversation.
  if (type && own.some((key) => old[key] === true))
    return { kind: "suggest", because: "every assistant is told this note" };
  if (!moves && isAddition(type, before, after)) return { kind: "apply" };
  // As good as deleting it.
  if (isEmptied(before, after)) return { kind: "suggest", because: "it empties the note" };
  return direct
    ? { kind: "apply", changes: true }
    : { kind: "suggest", because: "it changes what is already there" };
}
