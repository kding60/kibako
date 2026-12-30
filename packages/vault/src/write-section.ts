// What a person wrote on a note's page, back in the lines it came from.
import { bodySections, type Place, placesIn, sectionFor, withItem } from "./body.ts";
import { sameValue } from "./equal.ts";
import { replaceLines } from "./note.ts";
import { splitNote } from "./text.ts";
import type { SectionDef, VaultType } from "./type-file.ts";
import { fenceTracker } from "./view/fence.ts";

/** The field of what is written under a heading of the person's own, at the end of the note. */
const NEW_PLACE = "new";

const ITEM = /^(?:[-*+]|\d+[.)])(?:\s|$)/;
const EMPTY_ITEM = /^\s*(?:[-*+]|\d+[.)])(?:\s+\[.\])?\s*$/;
/** An entry that was begun with its day, and nothing more. */
const ONLY_DAY = /^([-*+]\s+\d{4}-\d\d-\d\d)\s*:\s*$/;
const OWN_HEADING = /^##[ \t]+\S/;

/** The words as this section takes them: a line typed without its bullet or box gets one. Lines that were there stay. */
function asItems(section: SectionDef, was: string, words: string): string {
  if (section.type === "text") return words;
  const there = new Set(was.split("\n"));
  const fenced = fenceTracker();
  const mark = section.type === "steps" ? "1. " : section.type === "tasks" ? "- [ ] " : "- ";
  const lines = words.split("\n").flatMap((line) => {
    if (fenced(line)) return [line];
    if (EMPTY_ITEM.test(line)) return [];
    if (there.has(line)) return [line];
    const day = section.type === "log" ? ONLY_DAY.exec(line)?.[1] : undefined;
    // Where the days are counted, one alone says enough.
    if (day !== undefined) return section.count ? [day] : [];
    if (/^\S/.test(line) && !/^[#>|]/.test(line) && !ITEM.test(line)) return [mark + line];
    return section.type === "tasks" ? [line.replace(/^([-*+]\s+)(?!\s*\[.\]\s)/, "$1[ ] ")] : [line];
  });
  if (section.type !== "steps") return lines.join("\n");
  // Steps that were counted stay counted when one is put between them.
  const counts = was.split("\n").flatMap((line) => /^(\d+)[.)]\s/.exec(line)?.[1] ?? []);
  if (!counts.every((count, i) => Number(count) === i + 1)) return lines.join("\n");
  let n = 0;
  return lines.map((line) => line.replace(/^\d+(?=[.)]\s)/, () => String(++n))).join("\n");
}

/** The same for words with headings in them: what is under each is what that heading says. */
function partsAsItems(
  type: VaultType,
  first: SectionDef | undefined,
  was: string,
  words: string,
  above: Place[],
): string {
  // Of a heading that is there twice, only the first is the type's.
  const seen = new Set(above.map((p) => p.section));
  const lines = words.split("\n");
  const starts = bodySections(lines, 0);
  return starts
    .map(({ heading, line, to }) => {
      const named = heading === null ? first : sectionFor(type, heading);
      const def = seen.has(named) ? undefined : named;
      seen.add(def);
      const part = lines.slice(line, to).join("\n");
      return { part: def ? asItems(def, was, part) : part, isThere: to > line };
    })
    .flatMap(({ part, isThere }) => (isThere ? [part] : []))
    .join("\n")
    .trimEnd();
}

/** Where words stand in the note, to change them again. */
export interface Written {
  field: string;
  words: string;
}

export type WriteResult =
  | ({ ok: true; text: string } & Written)
  /** `now`: what stands there instead, when somebody else changed it. */
  | { ok: false; message: string; now?: Written };

/**
 * Put `words` where the page shows `field`: a section with its heading, which can become another one. `was` is what
 * the person saw there; if the note says something else by now nothing is written. A section the note doesn't have
 * yet gets its heading where the type has it.
 */
export function setSection(
  type: VaultType,
  text: string,
  field: string,
  was: string,
  words: string,
): WriteResult {
  const { lines, bodyStart } = splitNote(text);
  const places = placesIn(type, lines, bodyStart);
  // A list that could not be read is shown, and changed, as it is written.
  const key = places.some((p) => p.field === field) ? field : field.replace(/_text$/, "");
  const def = type.sections.find((s) => s.key === key);
  const own = (p: Place) => (def ? p.field === key : !p.section);
  const found =
    spanOf(lines, places, was, (p) => p.field === key) ??
    // Other words may have come before it meanwhile, which only changes what it is called.
    (was === "" ? null : spanOf(lines, places, was, own));
  const before = found ? wordsOf(lines, places, found) : "";
  const clean = words.replaceAll("\r", "").replace(/^(?:[ \t]*\n)+|\s+$/g, "");
  const next =
    def && key === field && clean !== before
      ? // Without the heading it had it is not known to be a list any more, and will be refused.
        partsAsItems(type, found?.whole ? undefined : def, before, clean, places.slice(0, found?.first))
      : clean;
  if (!found) {
    const free = was === "" && (def ? !places.some((p) => p.field === key) : field === NEW_PLACE);
    if (!free) {
      const there = spanNow(places, was, (p) => p.field === key, def !== undefined);
      return {
        ok: false,
        message: "This was changed somewhere else while you were writing.",
        now: there
          ? { field: (places[there.first] as Place).field, words: wordsOf(lines, places, there) }
          : { field: def ? field : NEW_PLACE, words: "" },
      };
    }
    if (next === "") return { ok: true, text, field, words: "" };
    return checked(
      type,
      text,
      def ? withItem(type, text, def, next) : withLast(text, next),
      field,
      null,
      next,
    );
  }
  if (next === before) return { ok: true, text, field, words: before };
  return checked(type, text, inPlace(text, lines, places, found, next), field, found, next);
}

/** The first and the last place of words that run over a heading: one typed there is a place of its own. */
interface Span {
  first: number;
  last: number;
  /** With the heading the type gives it: the person wrote it there. */
  whole: boolean;
}

const startOf = (places: Place[], { first, whole }: Span): number =>
  (whole ? places[first]?.head : places[first]?.from) ?? 0;

const wordsOf = (lines: string[], places: Place[], span: Span): string =>
  lines.slice(startOf(places, span), places[span.last]?.to).join("\n").trimEnd();

function spanOf(lines: string[], places: Place[], words: string, from: (p: Place) => boolean): Span | null {
  for (const [first, place] of places.entries()) {
    if (!from(place)) continue;
    for (const whole of [false, true])
      for (let last = first; last < places.length; last++) {
        const said = wordsOf(lines, places, { first, last, whole });
        if (said === words) return { first, last, whole };
        if (said.length > words.length) break;
      }
  }
  return null;
}

/** What stands where words stood that are not there any more, going by the headings they had. */
function spanNow(places: Place[], was: string, named: (p: Place) => boolean, known: boolean): Span | null {
  const headings = bodySections(was.split("\n"), 0).flatMap((s) => s.heading ?? []);
  const headed = OWN_HEADING.test(was);
  const alike = places.flatMap((p, i) =>
    (known ? named(p) : !p.section && p.heading === (headed ? headings[0] : null)) ? [i] : [],
  );
  // Of two that are called the same it can't be said which it was.
  if (alike.length !== 1) return null;
  const first = alike[0] as number;
  let last = first;
  for (const heading of headed ? headings.slice(1) : headings) {
    if (places[last + 1]?.heading !== heading) break;
    last += 1;
  }
  return { first, last, whole: known && headed };
}

/** At the end of the note, with an empty line before it. */
function withLast(text: string, words: string): string {
  const eol = /\r?\n/.exec(text)?.[0] ?? "\n";
  return `${text.trimEnd()}${eol}${eol}${words.replaceAll("\n", eol)}${text.endsWith("\n") ? eol : ""}`;
}

function inPlace(text: string, lines: string[], places: Place[], span: Span, words: string): string {
  const { line, heading, text: said } = places[span.first] as Place;
  const from = startOf(places, span);
  let { to } = places[span.last] as Place;
  if (words === "") {
    if (lines.slice(to).every((l) => l.trim() === "")) {
      // The last words of the note: it ends after what stands before them.
      const eol = /\r?\n$/.exec(text)?.[0] ?? "";
      return `${cut(text, from, lines.length).trimEnd()}${eol}`;
    }
    // The empty lines after it would stand beside those before it.
    if ((lines[from - 1] ?? "").trim() === "" || from === line)
      while ((lines[to] ?? "").trim() === "") to += 1;
    return cut(text, from, to);
  }
  if (said !== "" || span.whole || span.first !== span.last) return replaceLines(text, from, to, words);
  // A heading with nothing under it.
  const under = heading === null ? from : line + 1;
  const blank = under < lines.length && (lines[under] ?? "").trim() === "";
  if (blank) return replaceLines(text, under, under + 1, under + 1 < lines.length ? `${words}\n` : words);
  return replaceLines(text, line, line + 1, `${lines[line]}\n${words}${under < lines.length ? "\n" : ""}`);
}

/** Whole lines out, with their endings. */
function cut(text: string, from: number, to: number): string {
  const ends = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  return text.slice(0, ends[from]) + text.slice(ends[to] ?? text.length);
}

/** Refuses words that would swallow the rest of the note, such as a block of code nobody closed. */
function checked(
  type: VaultType,
  before: string,
  after: string,
  field: string,
  span: Span | null,
  words: string,
): WriteResult {
  const read = (text: string) => {
    const { yaml, lines, bodyStart } = splitNote(text);
    return { yaml, lines, places: placesIn(type, lines, bodyStart) };
  };
  const was = read(before);
  const is = read(after);
  const said = (of: ReturnType<typeof read>, from: number, to?: number) =>
    of.places.slice(from, to).map((p) => {
      const start = p.heading === null ? p.head : p.line;
      return of.lines.slice(start, p.to).join("\n").trimEnd();
    });
  const stood = said(was, 0);
  const first = span ? span.first : said(is, 0).findIndex((words, i) => words !== stood[i]);
  const rest = was.places.slice(span ? span.last + 1 : first);
  const end = is.places.length - rest.length;
  const same =
    first >= 0 &&
    end >= first &&
    was.yaml === is.yaml &&
    sameValue(said(is, 0, first), said(was, 0, first)) &&
    sameValue(said(is, end), said(was, was.places.length - rest.length)) &&
    // Of a heading that is there twice, the second is the type's once the first is another; never the other way.
    rest.every((p, i) => !p.section || p.section === is.places[end + i]?.section);
  if (!same) {
    const place = span ? was.places[span.first] : undefined;
    const headless =
      !OWN_HEADING.test(words) &&
      (span ? !!place?.heading && (span.whole || !place.section) : field === NEW_PLACE);
    return {
      ok: false,
      message: headless
        ? "Start this with a heading, such as “## Ideas”. Without one it would become part of what stands above it."
        : "The rest of the note would be read as part of this. Look for a ``` with no end, or a heading that is there twice.",
    };
  }
  const place = is.places[first];
  if (end === first && words !== "")
    return {
      ok: false,
      message: "This alone would be read as the title of the note. Write something under it.",
    };
  // Words of the person's own that are gone have no place any more.
  if (!place || end === first) return { ok: true, text: after, field: NEW_PLACE, words: "" };
  const kept = place.section && field === `${place.field}_text` ? field : place.field;
  const spans = [false, true].map((whole) => ({ first, last: end - 1, whole }));
  const stands = spans.map((s) => wordsOf(is.lines, is.places, s));
  return {
    ok: true,
    text: after,
    field: kept,
    words: stands.find((w) => w === words) ?? stands[OWN_HEADING.test(words) ? 1 : 0] ?? "",
  };
}
