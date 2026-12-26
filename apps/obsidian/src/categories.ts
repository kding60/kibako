// How the collections, and the notes that are in none, are gathered under the categories the types name.
// No Obsidian here.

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

const sameFolder = (path: string) => path.replace(/^\/+|\/+$/g, "").toLowerCase();

/** What Kibako shows for a folder: the type kept in it, or the one category that all the types below it are in. */
export function placeOf<T extends Placed>(
  folder: string,
  types: readonly T[],
): { type: T } | { category: string } | null {
  const path = sameFolder(folder);
  const type = types.find((t) => sameFolder(t.folder) === path);
  if (type) return { type };
  const [first, ...rest] = types.filter((t) => sameFolder(t.folder).startsWith(`${path}/`));
  if (!first?.category) return null;
  const { category } = first;
  return rest.every((t) => isCategory(category, t.category)) ? { category } : null;
}

/**
 * Where a note without a type is listed, by the nearest folder above it that says so: with the type kept in that
 * folder, or with the category of the types whose folders are right in it. Further up, a folder such as "areas"
 * can hold much that has nothing to do with the category.
 */
export function placeOfNote<T extends Placed>(
  path: string,
  types: readonly T[],
): { type: T } | { category: string } | null {
  const holders = new Set(types.map((t) => sameFolder(t.folder).replace(/\/?[^/]*$/, "")));
  for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
    const folder = path.slice(0, end);
    const place = placeOf(folder, types);
    if (place && ("type" in place || holders.has(sameFolder(folder)))) return place;
  }
  return null;
}

/**
 * The collections in no category, then the categories A to Z, each collection and each category with the `notes`
 * kept in its folder, and the notes that are in none. Each note is in one of these. All keep the order they are given.
 */
export function byCategory<T extends Listed, N extends { path: string }>(
  collections: readonly T[],
  notes: readonly N[],
): { alone: WithNotes<T, N>[]; categories: Category<T, N>[]; others: N[] } {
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
  const others: N[] = [];
  const types = all.map((c) => c.type);
  const listOf = (path: string): N[] => {
    const place = placeOfNote(path, types);
    if (!place) return others;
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
  return { alone, categories: categories.sort((a, b) => a.name.localeCompare(b.name)), others };
}
