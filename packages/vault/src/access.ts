// What an assistant that reaches the vault through a server may do to a note on its own. Adding is
// fine; anything that changes or removes what is there waits as a suggestion for the person, and one
// choice is theirs alone: what every assistant is told.
import { sameValue } from "./equal.ts";
import { ARCHIVED_PROPERTY, imageTarget, noteTypeOf, parseNote } from "./note.ts";
import { splitNote } from "./text.ts";
import type { VaultType } from "./type-file.ts";
import { readProperties } from "./yaml.ts";

export type Verdict =
  | { kind: "apply" }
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

/** True when `after` is `before` with things added: every line, property and list item is still there. */
export function isAddition(type: VaultType, before: string, after: string): boolean {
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

/** A picture markdown loads, and a tag with an attribute that can load something. */
const LOADS =
  /!\[[^\]]*\]\(\s*<?\s*(?:[a-z][a-z\d+.-]*:)?\/\/[^\s)>]*|!\[(?!\[)[^\]]*\](?!\()|<[a-z][\w:-]*[\s/][^>]*\b(?:src|srcset|href|style|poster|data|background)\s*=[^>]*/gi;

/**
 * Whether showing `after` loads something from the web that `before` did not. The address itself can carry words
 * out of other notes, to whoever wrote what the assistant has just read.
 */
export function loadsMore(type: VaultType, before: string | null, after: string): boolean {
  const loaded = (text: string) => [
    ...(text.match(LOADS) ?? []),
    ...type.fields
      .filter((f) => f.type === "image")
      .map((f) => imageTarget(readProperties(splitNote(text).yaml)?.[f.key]) ?? "")
      .filter((target) => target.includes("//")),
  ];
  const had = new Set(loaded(before ?? ""));
  return loaded(after).some((one) => !had.has(one));
}

/** Properties only the person sets: the type's pin checkboxes. */
const ownKeys = (type: VaultType): string[] => type.fields.filter((f) => f.pin).map((f) => f.key);

/** `before` is null for a new note. */
export function judge(type: VaultType, before: string | null, after: string): Verdict {
  const next = readProperties(splitNote(after).yaml);
  if (next === null)
    return { kind: "refuse", message: "The properties (between the two --- lines) are not valid yaml." };
  if (noteTypeOf(after) !== type.id || next.kibako !== type.id)
    return { kind: "refuse", message: `Keep "kibako: ${type.id}" in the properties.` };
  const old = before === null ? {} : (readProperties(splitNote(before).yaml) ?? {});
  for (const key of ownKeys(type)) {
    const was = old[key] ?? false;
    const is = next[key] ?? false;
    if (!sameValue(was, is))
      return { kind: "refuse", message: `Only the user sets "${key}", in Obsidian. Leave it as it is.` };
  }
  if (before === null)
    return next[ARCHIVED_PROPERTY] === true
      ? { kind: "refuse", message: "Leave out archived: the user would not come across the new note." }
      : { kind: "apply" };
  // Nothing is lost, but the person would no longer come across it.
  const away = next[ARCHIVED_PROPERTY] === true;
  if (away !== (old[ARCHIVED_PROPERTY] === true))
    return {
      kind: "suggest",
      because: away ? "it archives the note" : "it takes the note out of the archive",
    };
  if (ownKeys(type).some((key) => old[key] === true))
    return { kind: "suggest", because: "every assistant is told this note" };
  if (!isAddition(type, before, after))
    return { kind: "suggest", because: "it changes what is already there" };
  return { kind: "apply" };
}
