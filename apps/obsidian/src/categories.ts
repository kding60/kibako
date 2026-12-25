// How the collections, and the notes that are in none, are gathered under the categories the types name.
// No Obsidian here.

interface Placed {
  folder: string;
  category: string | null;
}

interface Listed {
  type: Placed;
}

export interface Category<T, N> {
  /** As the first of its types writes it. */
  name: string;
  collections: T[];
  /** The notes in its folders that are in no collection. */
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
 * The category a note is kept in: that of the nearest folder above it with a type's folder right in it, or
 * that is one. Further up, a folder such as "areas" can hold much that has nothing to do with the category.
 */
export function categoryOf(path: string, types: readonly Placed[]): string | null {
  const holders = new Set(types.map((t) => sameFolder(t.folder).replace(/\/?[^/]*$/, "")));
  for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
    const folder = path.slice(0, end);
    const place = placeOf(folder, types);
    if (!place) continue;
    if ("type" in place) return place.type.category;
    if (holders.has(sameFolder(folder))) return place.category;
  }
  return null;
}

/**
 * The collections in no category, then the categories A to Z, each with the `notes` kept in its folders, and
 * the notes that are in none. All keep the order they are given.
 */
export function byCategory<T extends Listed, N extends { path: string }>(
  collections: readonly T[],
  notes: readonly N[],
): { alone: T[]; categories: Category<T, N>[]; others: N[] } {
  const alone: T[] = [];
  const categories: Category<T, N>[] = [];
  for (const collection of collections) {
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
  const types = collections.map((c) => c.type);
  // Worked out once for each folder: a vault has far fewer of them than notes.
  const ofFolder = new Map<string, Category<T, N> | undefined>();
  for (const note of notes) {
    const folder = note.path.slice(0, note.path.lastIndexOf("/") + 1);
    if (!ofFolder.has(folder)) {
      const name = categoryOf(note.path, types);
      ofFolder.set(
        folder,
        categories.find((c) => isCategory(c.name, name)),
      );
    }
    (ofFolder.get(folder)?.notes ?? others).push(note);
  }
  return { alone, categories: categories.sort((a, b) => a.name.localeCompare(b.name)), others };
}
