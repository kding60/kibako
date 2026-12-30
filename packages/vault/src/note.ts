// A note of a type: frontmatter + `## Section` lists → the record the renderers draw, and the two
// small writes the views make (tick, date or add a task, set a property). Writes touch only the lines
// that hold the value; the rest of the file stays byte for byte as the person wrote it.

import { isMap, isScalar, LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import { type ListItem, listItems, placesIn, sectionFor, sectionIn, withItem } from "./body.ts";
import { checkValues } from "./check-values.ts";
import { sameValue } from "./equal.ts";
import {
  dueTask,
  isIsoDate,
  parseCheckItem,
  parseLogItem,
  parseMinutes,
  parseTaskItem,
  type TaskItem,
} from "./items.ts";
import { type Problem, plain, slug, splice, splitNote } from "./text.ts";
import { type FieldDef, isoOrYearly, type SectionDef, type VaultType } from "./type-file.ts";
import type { DetailBlock, DetailSpec, JsonObject, PhotoValue } from "./view/index.ts";
import { readProperties } from "./yaml.ts";

/** The property that makes a note a Kibako note: `kibako: recipe`. */
export const TYPE_PROPERTY = "kibako";
/** Of any type: `archived: true` puts a note away. */
export const ARCHIVED_PROPERTY = "archived";

export interface ParseOptions {
  /** Used when the note has no `title` property: the file's name without ".md". */
  fileName: string;
  /**
   * What an image value ("[[pie.jpg]]", "attachments/pie.jpg", a web address) shows; null when there is
   * no such image. Without it images are left out and not checked.
   */
  resolveImage?: (target: string, field: string) => Omit<PhotoValue, "alt"> | null;
}

export interface VaultNote {
  title: string;
  /** What the renderers read. Never holds a value that failed the type's checks. */
  data: JsonObject;
  /** The type's page, plus anything in the note the type does not name, so nothing is hidden. */
  detail: DetailSpec;
  /** As the note has it, by the field that shows it, sections with their heading: what a page changes there. Without markup lost. */
  source: Record<string, string>;
  problems: Problem[];
}

interface Extra {
  field: string;
  title?: string;
  text: string;
}

/** The note's type name, or null for an ordinary note. Cheap: used on every file of a vault. */
export function noteTypeOf(text: string): string | null {
  const { yaml } = splitNote(text);
  const m = yaml === null ? null : /^kibako:[ \t]*["']?([^"'\s#]+)["']?[ \t]*(?:#.*)?$/m.exec(yaml);
  return m?.[1] ?? null;
}

/** "[[pie.jpg|300]]", "![x](pie.jpg)" and an unquoted [[pie.jpg]] (which YAML reads as a list) → pie.jpg. */
export function imageTarget(value: unknown): string | null {
  if (Array.isArray(value)) return value.length === 1 ? imageTarget(value[0]) : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  const target =
    /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(text)?.[1] ??
    /^!\[[^\]]*\]\(([^)]+)\)$/.exec(text)?.[1] ??
    text;
  return target.trim() || null;
}

/** Forgive how people type a value; the type's schema still decides whether it is valid. */
function coerce(field: FieldDef, value: unknown): unknown {
  switch (field.type) {
    case "list":
      if (Array.isArray(value)) return value.map((v) => (typeof v === "number" ? String(v) : v));
      return typeof value === "string"
        ? value
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean)
        : value;
    case "minutes":
      return parseMinutes(value);
    case "text":
    case "choice":
      return typeof value === "number" ? String(value) : typeof value === "string" ? plain(value) : value;
    default:
      return value;
  }
}

/** Letters only, singular: "Cook-Times" and "cook_time" are the same word to a person. */
const loose = (text: string) => slug(text).replaceAll("_", "").replace(/s$/, "");

export function parseNote(type: VaultType, text: string, options: ParseOptions): VaultNote {
  const problems: Problem[] = [];
  const report = (line: number, message: string, severity: Problem["severity"] = "error") =>
    problems.push({ line, message, severity });
  const { yaml, bodyStart, lines } = splitNote(text);
  const data: JsonObject = {};
  const source: Record<string, string> = {};
  /** 1-based line of each top-level value, for the schema's complaints. */
  const lineOfKey = new Map<string, number>();

  // ---- Properties ----
  if (yaml !== null) {
    const counter = new LineCounter();
    const doc = parseDocument(yaml, { lineCounter: counter });
    for (const e of doc.errors) {
      report(
        counter.linePos(e.pos[0]).line + 1,
        `Properties: ${e.message.split("\n")[0]?.replace(/:$/, "")}`,
      );
    }
    if (doc.errors.length === 0 && isMap(doc.contents)) {
      for (const pair of doc.contents.items) {
        if (!isScalar(pair.key)) continue;
        const key = String(pair.key.value);
        const line = counter.linePos(pair.key.range?.[0] ?? 0).line + 1;
        const node = pair.value as { toJS?: (doc: unknown) => unknown } | null;
        const value = node?.toJS ? node.toJS(doc) : null;
        if (key === "title") {
          if (value !== null && value !== "") data.title = typeof value === "number" ? String(value) : value;
          lineOfKey.set(key, line);
          continue;
        }
        if (key === ARCHIVED_PROPERTY) {
          if (typeof value === "boolean") data[key] = value;
          // Anything else, such as a date, is a property of the person's own.
          else if (typeof value === "string" && /^(yes|no|on|off|true|false)$/i.test(value.trim()))
            report(line, `${key}: write true or false`);
          continue;
        }
        const field = type.fields.find((f) => f.key === key);
        if (!field) {
          const near = type.fields.find((f) => loose(f.key) === loose(key));
          if (near) report(line, `"${key}" is not read; did you mean "${near.key}"?`);
          continue;
        }
        lineOfKey.set(key, line);
        // An empty property is Obsidian's "nothing here yet".
        if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) continue;
        if (field.type === "image") {
          const target = imageTarget(value);
          const image = target && options.resolveImage?.(target, key);
          if (image) data[key] = image;
          else if (options.resolveImage)
            report(line, `${key}: there is no image "${target ?? String(value)}" in the vault`);
          continue;
        }
        if (key === "tags") {
          const spaced = [value].flat().find((t): t is string => typeof t === "string" && /\S\s+\S/.test(t));
          if (spaced)
            report(line, `tags: Obsidian tags have no spaces; write "${spaced.trim().replace(/\s+/g, "-")}"`);
        }
        data[key] = coerce(field, value);
        if (field.type === "text" && typeof value === "string") source[`data.${key}`] = value.trim();
      }
    }
  }
  if (data.title === undefined) data.title = options.fileName;
  for (const f of type.fields) {
    const image = f.type === "image" ? data[f.key] : undefined;
    if (image) data[f.key] = { ...image, alt: String(data.title) };
  }

  // ---- Sections ----
  const prose = new Map<string, string>();
  const extra: Extra[] = [];
  for (const place of placesIn(type, lines, bodyStart)) {
    const { section, heading, text } = place;
    if (!section) {
      if (heading === null) {
        source[`data.${place.field}`] = text;
        extra.push({ field: place.field, text: text.trim() });
        continue;
      }
      const twice = sectionFor(type, heading);
      const near = twice ? undefined : type.sections.find((x) => loose(x.heading) === loose(heading));
      if (twice) report(place.line + 1, `"## ${heading}" appears twice; keep one ${twice.heading} section`);
      if (near)
        report(place.line + 1, `"## ${heading}" is shown as plain text; did you mean "## ${near.heading}"?`);
      source[`data.${place.field}`] = text;
      extra.push({ field: place.field, title: heading, text: text.replace(/^.*\n?/, "").trim() });
      continue;
    }
    lineOfKey.set(section.key, place.line + 1);
    if (text === "") continue;
    source[`data.${section.key}`] = lines.slice(place.line, place.to).join("\n").trimEnd();
    if (section.type === "text") {
      data[section.key] = text.trim();
      continue;
    }
    const { items, stray } = listItems(lines, place.from, place.to);
    if (stray !== null) {
      // Shown as written instead of dropping the lines that do not fit.
      report(
        stray + 1,
        `${section.heading}: write one flat ${section.type === "steps" ? "numbered " : ""}list, with no sub-headings, nested bullets or paragraphs`,
      );
      prose.set(section.key, text.trim());
      continue;
    }
    const parsed = parseItems(section, items, report);
    if (parsed === null) prose.set(section.key, text.trim());
    else if (parsed.length > 0) data[section.key] = parsed;
  }

  // ---- The type's own rules ----
  for (const { key, missing, message } of checkValues(type.schema, data)) {
    const line = lineOfKey.get(key) ?? 1;
    if (!missing) {
      report(line, `${key}: ${message}`);
      delete data[key];
    } else if (!prose.has(key)) {
      const section = type.sections.find((s) => s.key === key);
      report(
        line,
        section
          ? `Needs a "## ${section.heading}" section with something in it`
          : `Needs a "${key}" property`,
      );
    }
  }

  const title = typeof data.title === "string" && data.title.trim() !== "" ? data.title : options.fileName;
  data.title = title;
  return {
    title,
    data,
    detail: withLeftovers(type.view.detail, prose, extra, data, source),
    source,
    problems: problems.sort((a, b) => a.line - b.line),
  };
}

function parseItems(
  section: SectionDef,
  items: ListItem[],
  report: (line: number, message: string, severity?: Problem["severity"]) => void,
): unknown[] | null {
  switch (section.type) {
    case "checklist":
      return items.map((i) => parseCheckItem(i.text, section.scalable === true));
    case "tasks":
      return items.map((i) => {
        const { item, boxed, badDue } = parseTaskItem(i.text);
        if (!boxed) report(i.line + 1, `${section.heading}: start each item with "- [ ]"`);
        if (badDue)
          report(i.line + 1, `${section.heading}: "${badDue}" is not a date; write (due YYYY-MM-DD)`);
        return item;
      });
    case "log": {
      const entries = items.map((i) => {
        const entry = parseLogItem(i.text, section.count);
        if (!entry)
          report(
            i.line + 1,
            `${section.heading}: start each entry with a date, e.g. "- 2026-12-01: ${section.count ? "Better with less salt" : "Lunch in town"}"`,
          );
        return entry;
      });
      return entries.includes(null) ? null : entries;
    }
    case "steps":
    case "list":
      return items.map((i) => plain(i.text));
    case "text":
      return null;
  }
}

/** The page with sections that could not be read as lists shown as written, then everything else. */
function withLeftovers(
  detail: DetailSpec,
  prose: Map<string, string>,
  extra: Extra[],
  data: JsonObject,
  source: Record<string, string>,
): DetailSpec {
  if (prose.size === 0 && extra.length === 0) return detail;
  const swap = (block: DetailBlock): DetailBlock => {
    const key = "field" in block ? block.field.slice("data.".length) : "";
    const text = prose.get(key);
    if (text === undefined) return block;
    data[`${key}_text`] = text;
    source[`data.${key}_text`] = source[`data.${key}`] ?? text;
    return {
      type: "markdown",
      field: `data.${key}_text`,
      ...("title" in block && block.title ? { title: block.title } : {}),
    };
  };
  const blocks = extra.map(({ field, title, text }): DetailBlock => {
    if (text) data[field] = text;
    return { type: "markdown", field: `data.${field}`, ...(title ? { title } : {}) };
  });
  // An introduction reads first; sections the type does not know follow what it does.
  const intro = extra[0] && extra[0].title === undefined ? blocks.slice(0, 1) : [];
  return {
    ...detail,
    main: [...intro, ...detail.main.map(swap), ...blocks.slice(intro.length)],
    ...(detail.sidebar ? { sidebar: detail.sidebar.map(swap) } : {}),
  };
}

export type EditResult = { ok: true; text: string } | { ok: false; message: string };

const CHANGED = "The note changed in the meantime. Try again.";

/** Replace one line, keeping its line ending. */
function replaceLine(text: string, index: number, change: (line: string) => string | null): EditResult {
  const lines = text.split("\n");
  const line = lines[index];
  if (line === undefined) return { ok: false, message: CHANGED };
  const next = change(line.replace(/\r$/, ""));
  if (next === null) return { ok: false, message: CHANGED };
  lines[index] = line.endsWith("\r") ? `${next}\r` : next;
  return { ok: true, text: lines.join("\n") };
}

/**
 * Tick or untick the task at `index`. `what` is the task the person clicked: if that line now says
 * something else (an assistant edited the note meanwhile), nothing is written.
 */
export function setTaskDone(
  type: VaultType,
  text: string,
  sectionKey: string,
  index: number,
  what: string,
  done: boolean,
): EditResult {
  const item = sectionIn(type, text, sectionKey).items[index];
  if (!item || parseTaskItem(item.text).item.what !== what) return { ok: false, message: CHANGED };
  const box = done ? "[x]" : "[ ]";
  return replaceLine(text, item.line, (line) => {
    const m = /^(\s*(?:[-*+]|\d+[.)])\s+)(\[.\]\s+)?(.*)$/.exec(line);
    return m ? `${m[1]}${box} ${m[3]}` : null;
  });
}

/** Whole lines in place of those from `from` up to `to`. */
export function replaceLines(text: string, from: number, to: number, words: string): string {
  const raw = text.split(/\r?\n/);
  const start = raw.slice(0, from).reduce((sum, l) => sum + l.length + 1, 0);
  const length = raw.slice(from, to).join("\n").length;
  return splice(text, start, length, words.replaceAll("\r\n", "\n"));
}

function withoutLine(text: string, raw: readonly string[], line: number, start: number): string {
  const last = line === raw.length - 1;
  return splice(text, start - (last ? 1 : 0), (raw[line] ?? "").length + 1, "");
}

const UNUSUAL = (heading: string): EditResult => ({
  ok: false,
  message: `Change “${heading}” in the note itself: it is written in an unusual way.`,
});
const NOT_HERE: EditResult = { ok: false, message: "That can only be changed in the note itself." };

/**
 * Give the task at `index` another date, or with null take its line away. Without an index, add one: under
 * the section's heading, which is put where the type has it when the note has none yet.
 */
export function setTaskDue(
  type: VaultType,
  text: string,
  sectionKey: string,
  what: string,
  due: string | null,
  index?: number,
): EditResult {
  const def = type.sections.find((s) => s.key === sectionKey && s.type === "tasks");
  if (!def || (due === null ? index === undefined : !isIsoDate(due))) return NOT_HERE;
  const { items, stray, raw, start } = sectionIn(type, text, sectionKey);
  const before = items.map((i) => parseTaskItem(i.text).item);

  let next: string;
  let wanted: TaskItem[];
  if (index !== undefined) {
    const item = items[index];
    if (!item || before[index]?.what !== what) return { ok: false, message: CHANGED };
    const line = raw[item.line] ?? "";
    if (due === null) {
      next = withoutLine(text, raw, item.line, start(item.line));
      wanted = before.filter((_, i) => i !== index);
    } else {
      next = splice(text, start(item.line), line.length, dueTask(line, due));
      wanted = before.map((task, i) => (i === index ? { ...task, due } : task));
    }
  } else {
    next = withItem(type, text, def, `- [ ] ${what} (due ${due})`);
    wanted = [...before, { what, done: false, ...(due === null ? {} : { due }) }];
  }
  // A section that is not one plain list, or a block nobody closed: the line would not be read as a task.
  const read = sectionIn(type, next, sectionKey);
  const same = sameValue(
    read.items.map((i) => parseTaskItem(i.text).item),
    wanted,
  );
  return stray === null && read.stray === null && same ? { ok: true, text: next } : UNUSUAL(def.heading);
}

/**
 * Say in a log whose days are counted that it was done on `date`, or take that back. Only a line that says
 * nothing but the date is taken back: words are the person's own.
 */
export function setLogDay(
  type: VaultType,
  text: string,
  sectionKey: string,
  date: string,
  on: boolean,
): EditResult {
  const def = type.sections.find((s) => s.key === sectionKey && s.type === "log" && s.count);
  if (!def || !isIsoDate(date)) return NOT_HERE;
  const { items, stray, raw, start } = sectionIn(type, text, sectionKey);
  const before = items.map((i) => parseLogItem(i.text, true));
  const bare = before.findLastIndex((entry) => entry?.date === date && entry.what === "");
  const there = items[bare];
  if (!on && !there) return { ok: false, message: CHANGED };
  const next =
    on || !there
      ? withItem(type, text, def, `- ${date}`)
      : withoutLine(text, raw, there.line, start(there.line));
  const wanted = on ? [...before, { date, what: "" }] : before.filter((_, i) => i !== bare);
  const read = sectionIn(type, next, sectionKey);
  const same = sameValue(
    read.items.map((i) => parseLogItem(i.text, true)),
    wanted,
  );
  return stray === null && read.stray === null && !before.includes(null) && same
    ? { ok: true, text: next }
    : UNUSUAL(def.heading);
}

/** What a page may set; a picture as the link to its file (null: nothing, unless it is required). */
function canSet(field: FieldDef | undefined, value: unknown): value is Settable {
  if (field === undefined) return false;
  if (field.type === "checkbox") return typeof value === "boolean";
  if (value === null) return !field.required;
  switch (field.type) {
    case "image":
      return isLine(value) && /^\[\[[^\][|]+\]\]$/.test(value);
    case "choice":
      return typeof value === "string" && (field.options ?? []).includes(value);
    case "date":
      return typeof value === "string" && isoOrYearly.safeParse(value).success;
    case "rating":
      return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= (field.max ?? 5);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "minutes":
      return typeof value === "number" && Number.isFinite(value) && value >= 0;
    case "list":
      return Array.isArray(value) && value.length > 0 && value.every(isLine);
    case "text":
    case "link":
      return isLine(value);
  }
}

/** A value as the person types it on the page: "1h 30" in minutes, "2,5" a number, an address without its start. */
function readTyped(field: FieldDef, typed: string): unknown {
  const words = typed.trim();
  if (words === "") return null;
  if (field.type === "minutes") {
    const minutes = parseMinutes(words);
    return typeof minutes === "number"
      ? minutes
      : new Error(`Write ${field.label} like 25 min or 1 h 30 min.`);
  }
  if (field.type === "number") {
    const n = Number(words.replace(/^(-?\d+),(\d{1,2})$/, "$1.$2").replace(/,(?=\d{3}(?:\D|$))/g, ""));
    return Number.isFinite(n) ? n : new Error(`Write ${field.label} as a number.`);
  }
  if (field.type !== "link" || /^https?:\/\//i.test(words)) return words;
  return /^[^\s/:]+\.[^\s:]+$/.test(words)
    ? `https://${words}`
    : new Error("Write a web address, like https://example.com.");
}

const isLine = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && !/[\r\n]/.test(value);

type Settable = boolean | number | string | string[] | null;

/** Words that need no quotes in yaml, whoever reads it: Obsidian's own reader takes a bare "no" for a tick. */
const BARE = /^(?!(?:true|false|yes|no|on|off|y|n|null)$)\p{L}[\p{L}\p{M}\p{N} '’/&+-]*$/iu;
const ADDRESS = /^https?:\/\/[^\s"']*[^\s"':]$/;
const inYaml = (value: Settable): string =>
  typeof value !== "string" || BARE.test(value) || ADDRESS.test(value) || isoOrYearly.safeParse(value).success
    ? String(value)
    : JSON.stringify(value);

/** The comment that ends a property's line, with the space before it; a # inside quotes is not one. */
const commentOf = (line: string): string =>
  /^[^:]+:(?:\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'))?(?:(?!\s+#).)*(\s+#.*)?$/.exec(line)?.[1] ?? "";

/**
 * Set one property, adding it at the end of the properties when the note has none yet. Only its line changes,
 * and a note whose properties would not read the same otherwise is refused.
 */
export function setProperty(type: VaultType, text: string, key: string, value: unknown): EditResult {
  const field = type.fields.find((f) => f.key === key);
  const typed = typeof value === "string" && field ? readTyped(field, value) : value;
  if (typed instanceof Error) return { ok: false, message: typed.message };
  if (!Object.is(typed, value)) return setProperty(type, text, key, typed);
  if (value === null && field?.required)
    return { ok: false, message: `${field.label} can’t be empty: every ${type.noun} has it.` };
  if (!canSet(field, value)) return { ok: false, message: "That can only be changed in the note itself." };
  if (key === "tags" && Array.isArray(value)) {
    // Obsidian's tags have no spaces.
    const tags = value.map((tag) => tag.trim().replace(/^#/, "").replace(/\s+/g, "-"));
    if (!sameValue(tags, value)) return setProperty(type, text, key, tags);
  }
  const { yaml } = splitNote(text);
  const now = yaml === null ? undefined : readProperties(yaml)?.[key];
  const empty = now === undefined || now === null || now === "" || (Array.isArray(now) && now.length === 0);
  // What can't be read is not on the page either, and may be words of theirs. A tick or a star is there all the same.
  if (field?.type !== "checkbox" && !field?.practice && !empty && !reads(type, key, now))
    return { ok: false, message: `“${key}” has something else written in it. Change it in the note itself.` };
  if (value !== null && !reads(type, key, value))
    return { ok: false, message: `“${value}” can’t be written here. Rename it in the type’s file.` };
  return writeProperty(text, key, value);
}

/** Whether a property says something its field can be. */
function reads(type: VaultType, key: string, value: unknown): boolean {
  const field = type.fields.find((f) => f.key === key);
  if (field?.type === "image") return imageTarget(value) !== null;
  const schema = type.schema.shape[key] as z.ZodType | undefined;
  return field !== undefined && schema?.safeParse(coerce(field, value)).success === true;
}

/** Give the note a title that its file's name can't be, or change the one it has. */
export const setTitle = (text: string, title: string): EditResult => writeProperty(text, "title", title);

/** Put a note away, of any type or of none, or take it out again. Only that line changes. */
export function setArchived(text: string, archived: boolean): EditResult {
  const { yaml } = splitNote(text);
  if (yaml === null) return { ok: true, text: withProperties(text, `${ARCHIVED_PROPERTY}: ${archived}`) };
  const now = readProperties(yaml)?.[ARCHIVED_PROPERTY];
  if (typeof now !== "boolean" && now !== undefined && now !== null)
    return { ok: false, message: `This note’s “archived” property says something else. Rename it first.` };
  return writeProperty(text, ARCHIVED_PROPERTY, archived);
}

function writeProperty(text: string, key: string, value: Settable): EditResult {
  const { yaml, bodyStart, lines } = splitNote(text);
  if (yaml === null) return { ok: false, message: "This note has no properties to change." };
  const before = readProperties(yaml);
  if (before === null)
    return { ok: false, message: "The properties at the top of this note can’t be read. Fix them first." };
  // A year in a list of tags is a number to yaml, and stays as it is written.
  const plainly = (said: unknown) => (Array.isArray(said) ? said.map(String) : said);
  const checked = (next: EditResult): EditResult => {
    if (!next.ok) return next;
    const after = readProperties(splitNote(next.text).yaml);
    return after && sameValue({ ...after, [key]: plainly(after[key]) }, { ...before, [key]: value })
      ? next
      : { ok: false, message: `Change “${key}” in the note itself: it is written in an unusual way.` };
  };
  const eol = /\r?\n/.exec(text)?.[0] ?? "\n";
  const at = lines.findIndex((l, i) => i > 0 && i < bodyStart - 1 && l.startsWith(`${key}:`));
  if (at < 0) {
    const line = Array.isArray(value) ? listOf(key, value, "", []) : lineOf(key, value, "");
    return checked(replaceLine(text, bodyStart - 1, (end) => `${line.replaceAll("\n", eol)}${eol}${end}`));
  }
  // A list can go on under its line.
  let end = at + 1;
  for (let i = end; i < bodyStart - 1 && /^\s*(?:-(?:\s|$)|#|$)/.test(lines[i] ?? ""); i++)
    if (/^\s*-/.test(lines[i] ?? "")) end = i + 1;
  const old = lines[at] ?? "";
  const words = Array.isArray(value)
    ? listOf(key, value, old, lines.slice(at + 1, end))
    : lineOf(key, value, old);
  return checked({ ok: true, text: replaceLines(text, at, end, words) });
}

/** Between brackets, on one line, with the comment after it. */
const FLOW = /^[^:]+:\s*\[(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\]"'])*\](\s+#.*)?$/;

const lineOf = (key: string, value: Exclude<Settable, string[]>, old: string): string => {
  const comment = FLOW.test(old) ? (FLOW.exec(old)?.[1] ?? "") : commentOf(old);
  return `${key}:${value === null ? "" : ` ${inYaml(value)}`}${comment}`;
};

/** A list the way the note writes it: between brackets, or one below the other with the lines it has. */
function listOf(key: string, values: string[], old: string, items: string[]): string {
  const flow = FLOW.exec(old);
  if (flow) {
    // A bare comma or bracket would end the value there.
    const written = values.map((v) => (/^[\p{L}\p{N} -]+$/u.test(v) ? inYaml(v) : JSON.stringify(v)));
    return `${key}: [${written.join(", ")}]${flow[1] ?? ""}`;
  }
  const said = items.map((line) => {
    if (!/^\s*-/.test(line)) return { line, value: null };
    const [value] = (parseDocument(line.trim()).toJS() ?? []) as unknown[];
    return { line, value: String(value) };
  });
  const indent = /^\s*/.exec(said.find((s) => s.value !== null)?.line ?? "  ")?.[0] ?? "";
  const lineFor = (v: string) => said.find((s) => s.value === v)?.line ?? `${indent}- ${inYaml(v)}`;
  // What is between the items, such as a comment, stays where it is; what is new comes after them.
  const kept = said.filter((s) => s.value === null || values.includes(s.value));
  const order = kept.flatMap((s) => s.value ?? []);
  const lines = order.every((v, i) => v === values[i])
    ? [...kept.map((s) => s.line), ...values.slice(order.length).map(lineFor)]
    : [...said.filter((s) => s.value === null).map((s) => s.line), ...values.map(lineFor)];
  return [`${key}:${commentOf(old)}`, ...lines].join("\n");
}

/** The text of a note that has no properties yet, with this line as its first. */
function withProperties(text: string, line: string): string {
  const eol = /\r?\n/.exec(text)?.[0] ?? "\n";
  const start = text.startsWith("\uFEFF") ? 1 : 0;
  return `${text.slice(0, start)}---${eol}${line}${eol}---${eol}${text.slice(start)}`;
}

/**
 * Make an ordinary note one of a type by naming it in the properties. Nothing else in the file changes, and
 * a note whose properties would not read the same afterwards is refused.
 */
export function setNoteType(text: string, typeId: string): EditResult {
  const { yaml, bodyStart, lines } = splitNote(text);
  const before = readProperties(yaml);
  if (before === null)
    return { ok: false, message: "The properties at the top of this note can’t be read. Fix them first." };
  const line = `${TYPE_PROPERTY}: ${typeId}`;
  const eol = /\r?\n/.exec(text)?.[0] ?? "\n";
  let next: EditResult;
  if (yaml === null) {
    next = { ok: true, text: withProperties(text, line) };
  } else {
    const at = lines.findIndex((l, i) => i > 0 && i < bodyStart - 1 && l.startsWith(`${TYPE_PROPERTY}:`));
    next = replaceLine(text, Math.max(at, 0), (old) => (at < 0 ? `${old}${eol}${line}` : line));
  }
  if (!next.ok) return next;
  const after = readProperties(splitNote(next.text).yaml);
  return sameValue(after, { ...before, [TYPE_PROPERTY]: typeId })
    ? next
    : {
        ok: false,
        message: `Add “${line}” to this note’s properties yourself: they are written in an unusual way.`,
      };
}

/** A blank note of a type: its properties, empty, and a heading for each section. */
export function newNoteText(type: VaultType): string {
  const start = { checklist: "- ", tasks: "- [ ] ", steps: "1. ", list: "- ", log: "- ", text: "" } as const;
  return [
    "---",
    `${TYPE_PROPERTY}: ${type.id}`,
    ...type.fields.map((f) => (f.type === "checkbox" ? `${f.key}: false` : `${f.key}:`)),
    "---",
    ...type.sections.flatMap((s) => [`## ${s.heading}`, start[s.type], ""]),
  ].join("\n");
}
