// "@" in the box: the notes and folders it could be, and which ones the words of a question name. What goes along
// is what the words still say, so taking a name out of them takes the note out too. No Obsidian here.
import { folded, nameAt } from "../at-names.ts";

export interface Place {
  kind: "note" | "folder";
  path: string;
  /** What it is called after the @, which no other place is. */
  name: string;
  /** What it is found by, in plain small letters: its names, and its whole path. */
  names: string[];
  inPath: string;
  /** Its collection or its folder, or how many notes are in it. */
  about: string;
  icon: string;
  archived: boolean;
  /** When it was last changed. */
  changed: number;
}

/** Words with one space between them, whatever is between them in a name, a day or a path. */
const plain = (text: string) =>
  folded(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A place before it has a name; `also` are other names it goes by. */
export type Found = Omit<Place, "name" | "names" | "inPath"> & { also: string[] };

/** Everything that can be found, each with a name of its own: the path when two are called the same. */
export function named(places: readonly Found[]): Place[] {
  const short = ({ kind, path }: Found) => {
    const last = path.slice(path.lastIndexOf("/") + 1);
    return kind === "folder" ? `${last}/` : last.replace(/\.md$/, "");
  };
  const count = new Map<string, number>();
  for (const place of places) count.set(short(place), (count.get(short(place)) ?? 0) + 1);
  return places.map(({ also, ...place }) => {
    const own = short({ also, ...place });
    const full = place.path.replace(/\.md$/, "");
    return {
      ...place,
      name: count.get(own) === 1 ? own : place.kind === "folder" ? `${full}/` : full,
      names: [...new Set([own, ...also].map(plain))],
      inPath: ` ${plain(full)}`,
    };
  });
}

const FOLDERS = 3;

/** With nothing written yet, what was changed last. */
export function fitting(places: readonly Place[], query: string, most: number): Place[] {
  const wanted = plain(query);
  if (wanted === "" && query.trim() !== "") return [];
  const orderOf = ({ names, inPath }: Place): number | null => {
    if (names.includes(wanted)) return 0;
    if (names.some((name) => name.startsWith(wanted))) return 1;
    if (names.some((name) => name.includes(` ${wanted}`))) return 2;
    return query.includes("/") && inPath.includes(` ${wanted}`) ? 3 : null;
  };
  const found = places.flatMap((place) => {
    if (wanted === "") return place.archived ? [] : [{ place, order: 0 }];
    const order = orderOf(place);
    return order === null ? [] : [{ place, order: order + (place.archived ? 4 : 0) }];
  });
  found.sort((a, b) => a.order - b.order || b.place.changed - a.place.changed);
  let folders = 0;
  return found
    .filter(({ place }) => place.kind === "note" || ++folders <= FOLDERS)
    .slice(0, most)
    .map(({ place }) => place);
}

/** As where a link to a note may start: not in an address. */
const mayStart = /(?:^|[\s("“‘\p{Lo}])$/u;
/** Then it is another word: "@acme-labs", "@acme.com" or "@C++" is not acme or C. */
const goesOn = /^(?:[\p{L}\p{N}_+#@]|[-./][\p{L}\p{N}])/u;
/** Some scripts have no spaces between words. */
const isNext = /\p{Lo}$/u;

/** The place that is named after the @ that stands here; the longest name, when one begins like another. */
function placeAt(text: string, at: number, known: readonly Place[]): Place | null {
  if (!mayStart.test(text.slice(0, at))) return null;
  const after = text.slice(at + 1);
  return known
    .filter(({ name }) => {
      if (!after.startsWith(name)) return false;
      const rest = after.slice(name.length);
      return !goesOn.test(rest) || (isNext.test(name) && /^\p{Lo}/u.test(rest));
    })
    .reduce<Place | null>((best, one) => (best && best.name.length >= one.name.length ? best : one), null);
}

/** Those of these places that a text names, each once. */
export function placesIn(text: string, known: readonly Place[]): Place[] {
  const found = new Set<Place>();
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    const place = placeAt(text, at, known);
    if (place) found.add(place);
  }
  return [...found];
}

/**
 * What is being looked for before the caret; null when that is no @, or one that has its place already. `after` is
 * a place that it could be while a longer name is being written: "@Anna B", with Anna chosen before.
 */
export function lookedFor(
  text: string,
  caret: number,
  known: readonly Place[],
): { at: number; query: string; after: Place | null } | null {
  const before = text.slice(0, caret);
  const line = before.lastIndexOf("\n") + 1;
  const found = nameAt(before.slice(line));
  if (!found) return null;
  const at = line + found.at;
  const after = placeAt(text, at, known);
  if (after && found.query.trim().length <= after.name.length) return null;
  return { at, query: found.query, after };
}

/** What to offer for it. */
export function offeredFor(
  places: readonly Place[],
  { query, after }: { query: string; after: Place | null },
  most: number,
): Place[] {
  if (!after) return fitting(places, query, most);
  const wanted = folded(query);
  return fitting(
    places.filter(({ name }) => folded(name).startsWith(wanted)),
    query,
    most,
  );
}

/** The text without this place, and without the space that is left of it. */
export function without(text: string, place: Place, known: readonly Place[]): string {
  let left = text;
  for (let at = left.indexOf("@"); at !== -1; at = left.indexOf("@", at)) {
    if (placeAt(left, at, known) !== place) {
      at += 1;
      continue;
    }
    const rest = left.slice(at + 1 + place.name.length);
    left = left.slice(0, at) + (/(?:^|\s)$/.test(left.slice(0, at)) ? rest.replace(/^ /, "") : rest);
  }
  return left;
}
