// The body of a note as its lines: which section each belongs to, and the items of a list.
import { plain, slug, splice, splitNote } from "./text.ts";
import type { SectionDef, VaultType } from "./type-file.ts";
import { fenceTracker } from "./view/fence.ts";

export interface ListItem {
  text: string;
  /** 0-based line in the file. */
  line: number;
  marker: string;
}

export interface BodySection {
  heading: string | null;
  /** 0-based line of the heading (or of the first body line). */
  line: number;
  /** 0-based, inclusive start and exclusive end of the content. */
  from: number;
  to: number;
}

export function bodySections(lines: string[], bodyStart: number): BodySection[] {
  const out: BodySection[] = [{ heading: null, line: bodyStart, from: bodyStart, to: lines.length }];
  const fenced = fenceTracker();
  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (fenced(line)) continue;
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const last = out.at(-1);
    if (last) last.to = i;
    out.push({ heading: plain(heading).replace(/:$/, ""), line: i, from: i + 1, to: lines.length });
  }
  return out;
}

/** The section's list, or the first line that is not part of one flat list. */
export function listItems(
  lines: string[],
  from: number,
  to: number,
): { items: ListItem[]; stray: number | null } {
  const items: ListItem[] = [];
  for (let i = from; i < to; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") continue;
    // An item nobody has filled in yet, as a new note has.
    if (/^\s*(?:[-*+]|\d+[.)])(?:\s+\[.\])?\s*$/.test(line)) continue;
    const m = /^([-*+]|\d+[.)])\s+(.*\S)\s*$/.exec(line);
    if (m?.[1] && m[2]) {
      items.push({ text: m[2], line: i, marker: m[1] });
      continue;
    }
    // An indented line that is not a list item of its own continues the one above it.
    const last = items.at(-1);
    if (last && /^\s+\S/.test(line) && !/^\s+(?:[-*+]|\d+[.)])\s/.test(line)) last.text += ` ${line.trim()}`;
    else return { items, stray: i };
  }
  return { items, stray: null };
}

export function sectionFor(type: VaultType, heading: string): SectionDef | undefined {
  const key = slug(heading);
  return type.sections.find((s) => s.key === key || (s.also ?? []).some((a) => slug(a) === key));
}

/** A section of the type in a note's text, and what its items say. */
export function sectionIn(type: VaultType, text: string, key: string) {
  const { lines, bodyStart } = splitNote(text);
  const sections = bodySections(lines, bodyStart);
  const keyOf = (s: BodySection) => (s.heading === null ? undefined : sectionFor(type, s.heading)?.key);
  const section = sections.find((s) => keyOf(s) === key);
  const list = section ? listItems(lines, section.from, section.to) : { items: [], stray: null };
  const raw = text.split(/\r?\n/);
  const start = (line: number) => raw.slice(0, line).reduce((sum, l) => sum + l.length + 1, 0);
  return { ...list, section, sections, keyOf, lines, bodyStart, raw, start };
}

/**
 * One more line at the end of a section, whose heading is put where the type has it when the note has none. Words
 * that bring a heading keep it.
 */
export function withItem(type: VaultType, text: string, def: SectionDef, item: string): string {
  const { section, sections, keyOf, lines, bodyStart, raw, start } = sectionIn(type, text, def.key);
  const order = type.sections.indexOf(def);
  /** Puts whole lines before the line at `at`, or after the last one. */
  const insert = (at: number, added: string[]) =>
    at < raw.length
      ? splice(text, start(at), 0, `${added.join("\n")}\n`)
      : splice(text, start(at) - 1, 0, `\n${added.join("\n")}`);
  if (section) {
    let at = section.to;
    while (at > section.from && (lines[at - 1] ?? "").trim() === "") at -= 1;
    // The empty item a new note has is the one to fill.
    const blank = at > section.from && /^[-*+](?:\s+\[ \])?\s*$/.test(lines[at - 1] ?? "");
    return blank ? splice(text, start(at - 1), (raw[at - 1] ?? "").length, item) : insert(at, [item]);
  }
  const after = sections.find((s) => type.sections.findIndex(({ key }) => key === keyOf(s)) > order);
  const at = after?.line ?? (lines.at(-1) === "" ? lines.length - 1 : lines.length);
  const apart = at > bodyStart && (lines[at - 1] ?? "").trim() !== "";
  const heading = /^##[ \t]+\S/.test(item) ? [] : [`## ${def.heading}`];
  return insert(at, [...(apart ? [""] : []), ...heading, item, ...(after ? [""] : [])]);
}

/** What a page shows of the body in one piece, and which lines that is. */
export interface Place {
  /** The section's key; `extra_0`, `extra_1`… for words and headings the type doesn't name. */
  field: string;
  /** The type's own; not for one that is there twice. */
  section?: SectionDef;
  heading: string | null;
  /** 0-based line of the heading (or of the first body line). */
  line: number;
  /** Where it starts when its heading, or the note's own "# Title", is read with it. */
  head: number;
  /** The content without the blank lines around it. */
  from: number;
  to: number;
  /** What it says there; with its heading when that is the person's own. */
  text: string;
}

/** Everything in the body, in the order it stands there. */
export function placesIn(type: VaultType, lines: string[], bodyStart: number): Place[] {
  const seen = new Set<SectionDef>();
  let extras = 0;
  return bodySections(lines, bodyStart).flatMap((s): Place[] => {
    const known = s.heading === null ? undefined : sectionFor(type, s.heading);
    const section = known && !seen.has(known) ? known : undefined;
    if (section) seen.add(section);
    let { from, to } = s;
    let head = s.line;
    // The note's own "# Title" would repeat the page's title.
    if (s.heading === null) {
      while (from < to && (lines[from] ?? "").trim() === "") from += 1;
      head = from;
      if (/^#\s+./.test(lines[from] ?? "")) from += 1;
    }
    while (from < to && (lines[from] ?? "").trim() === "") from += 1;
    while (to > from && (lines[to - 1] ?? "").trim() === "") to -= 1;
    if (from === to) {
      if (s.heading === null) return [];
      from = s.from;
      to = s.from;
    }
    if (!section && s.heading !== null) from = s.line;
    const text = lines.slice(from, to).join("\n").trimEnd();
    const field = section?.key ?? `extra_${extras++}`;
    return [
      { field, ...(section ? { section } : {}), heading: s.heading, line: s.line, head, from, to, text },
    ];
  });
}
