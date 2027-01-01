// How the collections, and the notes that are in none, are gathered under the categories the types name.
// No Obsidian here.
import { isInbox, topFolder } from "./other-notes.ts";

interface Placed {
  folder: string;
  category: string | null;
}

interface Listed {
  type: Placed;
}

/** A collection, and the notes without a type that are kept in its folder. */
export type WithNotes<T, N> = T & { notes: N[] };

export interface Category<T, N> {
  /** As the first of its types writes it. */
  name: string;
  collections: WithNotes<T, N>[];
  /** The notes without a type in the folder that holds its collections, without those beside a collection. */
  notes: N[];
}

/** "Study" and "study" are one category. */
export const isCategory = (name: string, other: string | null): boolean =>
  other !== null && name.toLowerCase() === other.toLowerCase();

/** The type the person is at (as `current` in the sidebar), or those of its category, apart from the rest. */
export function byNearness<T extends { id: string; category: string | null }>(
  types: readonly T[],
  current: string | null,
): { near: T[]; rest: T[] } {
  const category = current?.match(/^(?:category|notes):(.+)$/)?.[1];
  const isNear = (t: T) =>
    current === `type:${t.id}` || (category !== undefined && isCategory(category, t.category));
  return { near: types.filter(isNear), rest: types.filter((t) => !isNear(t)) };
}

const trimmed = (path: string) => path.replace(/^\/+|\/+$/g, "");
const sameFolder = (path: string) => trimmed(path).toLowerCase();

/** The category a folder at the top of the vault is named after. */
const namedAfter = (folder: string, types: readonly Placed[]): string | null =>
  types.find((t) => isCategory(sameFolder(folder), t.category))?.category ?? null;

/**
 * What Kibako shows for a folder: the type kept in it, or the one category that all the types below it are in, or
 * else the category with its name.
 */
export function placeOf<T extends Placed>(
  folder: string,
  types: readonly T[],
): { type: T } | { category: string } | null {
  const path = sameFolder(folder);
  const type = types.find((t) => sameFolder(t.folder) === path);
  if (type) return { type };
  const [first, ...rest] = types.filter((t) => sameFolder(t.folder).startsWith(`${path}/`));
  const shared = first?.category && rest.every((t) => isCategory(t.category ?? "", first.category));
  const category = shared ? first.category : namedAfter(folder, types);
  return category === null ? null : { category };
}

/**
 * Where a note without a type is listed, by the nearest folder above it that says so: with the type kept in that
 * folder, or with the category of the types whose folders are right in it, or whose name it has. Further up, a
 * folder such as "areas" can hold much that has nothing to do with the category.
 */
export function placeOfNote<T extends Placed>(
  path: string,
  types: readonly T[],
): { type: T } | { category: string } | null {
  const holders = new Set(types.map((t) => sameFolder(t.folder).replace(/\/?[^/]*$/, "")));
  for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
    const folder = path.slice(0, end);
    const place = placeOf(folder, types);
    if (!place) continue;
    if ("type" in place || holders.has(sameFolder(folder)) || isCategory(sameFolder(folder), place.category))
      return place;
  }
  return null;
}

/** A list an ordinary note can be put in: a category's notes, or those beside a collection. */
export interface Destination {
  name: string;
  /** The category a collection is in; null for a category itself, and for a collection in none. */
  category: string | null;
  isCategory: boolean;
  folder: string;
}

/** Every such list the note at `path` is not in yet, in this order: a category stands above its collections. */
export function destinations<T extends Placed & { name: string }>(
  { alone, categories }: { alone: { type: T }[]; categories: { name: string; collections: { type: T }[] }[] },
  types: readonly T[],
  path: string,
): Destination[] {
  const ofType = ({ type }: { type: T }, category: string | null) => ({
    name: type.name,
    category,
    isCategory: false,
    folder: folderOfType(type, types),
  });
  return [
    ...alone.map((c) => ofType(c, null)),
    ...categories.flatMap(({ name, collections }) => [
      { name, category: null, isCategory: true, folder: folderOfCategory(name, types) },
      ...collections.map((c) => ofType(c, name)),
    ]),
  ].filter((d): d is Destination => d.folder !== null && !isKeptIn(path, d.folder, types));
}

type Place<T> = ReturnType<typeof placeOfNote<T & Placed>>;

const isSame = <T extends Placed>(a: Place<T>, b: Place<T>): boolean => {
  if (!a || !b) return a === b;
  if ("type" in a) return "type" in b && a.type === b.type;
  return "category" in b && isCategory(a.category, b.category);
};

/** The folder to keep a note in so that it is listed with this type; null when another type has the same one. */
export function folderOfType<T extends Placed>(type: T, types: readonly T[]): string | null {
  const folder = trimmed(type.folder);
  return isSame<T>(placeOfNote(`${folder}/`, types), { type }) ? folder : null;
}

/**
 * The same for a category: the folder that holds all its types', or else one with its name, which may not be there
 * yet. Null when notes in that would be listed elsewhere, or a folder can't have the name.
 */
export function folderOfCategory<T extends Placed>(category: string, types: readonly T[]): string | null {
  const holders = types
    .filter((t) => isCategory(category, t.category))
    .map((t) => trimmed(t.folder).replace(/\/?[^/]*$/, ""));
  const [first = ""] = holders;
  const shared = holders.every((h) => sameFolder(h) === sameFolder(first)) ? first : "";
  const named = /^[._]|[\\/:*?"<>|#^[\]]|[. ]$/.test(category) ? "" : category.toLowerCase();
  const fits = (folder: string) => folder !== "" && isSame<T>(placeOfNote(`${folder}/`, types), { category });
  return [shared, named].find(fits) ?? null;
}

/** Whether a note is already listed where one in this folder would be: in no list but the folder's own, it is in it. */
export function isKeptIn<T extends Placed>(path: string, folder: string, types: readonly T[]): boolean {
  const place = placeOfNote(`${folder}/`, types);
  if (!isSame<T>(placeOfNote(path, types), place)) return false;
  return place !== null || path.toLowerCase().startsWith(`${sameFolder(folder)}/`);
}

/**
 * The collections in no category, then the categories A to Z, each collection and each category with the `notes`
 * kept in its folder, and the notes that are in none, those in the inbox apart. Each note is in one of these. All keep
 * the order they are given.
 */
export function byCategory<T extends Listed, N extends { path: string }>(
  collections: readonly T[],
  notes: readonly N[],
): { alone: WithNotes<T, N>[]; categories: Category<T, N>[]; inbox: N[]; others: N[] } {
  const all = collections.map((c): WithNotes<T, N> => ({ ...c, notes: [] }));
  const alone: WithNotes<T, N>[] = [];
  const categories: Category<T, N>[] = [];
  for (const collection of all) {
    const { category } = collection.type;
    if (category === null) {
      alone.push(collection);
      continue;
    }
    const known = categories.find((c) => isCategory(c.name, category));
    if (known) known.collections.push(collection);
    else categories.push({ name: category, collections: [collection], notes: [] });
  }
  const inbox: N[] = [];
  const others: N[] = [];
  const types = all.map((c) => c.type);
  const listOf = (path: string): N[] => {
    const place = placeOfNote(path, types);
    if (!place) return isInbox(topFolder(path) ?? "") ? inbox : others;
    const list =
      "type" in place
        ? all.find((c) => c.type === place.type)
        : categories.find((c) => isCategory(c.name, place.category));
    return list?.notes ?? others;
  };
  // Worked out once for each folder: a vault has far fewer of them than notes.
  const ofFolder = new Map<string, N[]>();
  for (const note of notes) {
    const folder = note.path.slice(0, note.path.lastIndexOf("/") + 1);
    const list = ofFolder.get(folder) ?? listOf(note.path);
    ofFolder.set(folder, list);
    list.push(note);
  }
  return { alone, categories: categories.sort((a, b) => a.name.localeCompare(b.name)), inbox, others };
}
