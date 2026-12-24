// How the collections are gathered under the categories their types name. No Obsidian here.

interface Listed {
  type: { category: string | null };
}

export interface Category<T> {
  /** As the first of its types writes it. */
  name: string;
  collections: T[];
}

/** "Study" and "study" are one category. */
export const isCategory = (name: string, other: string | null): boolean =>
  other !== null && name.toLowerCase() === other.toLowerCase();

const sameFolder = (path: string) => path.replace(/^\/+|\/+$/g, "").toLowerCase();

/** What Kibako shows for a folder: the type kept in it, or the one category that all the types below it are in. */
export function placeOf<T extends { folder: string; category: string | null }>(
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

/** The collections in no category, then the categories A to Z; each keeps the order it is given. */
export function byCategory<T extends Listed>(
  collections: readonly T[],
): { alone: T[]; categories: Category<T>[] } {
  const alone: T[] = [];
  const categories: Category<T>[] = [];
  for (const collection of collections) {
    const { category } = collection.type;
    if (category === null) {
      alone.push(collection);
      continue;
    }
    const known = categories.find((c) => isCategory(c.name, category));
    if (known) known.collections.push(collection);
    else categories.push({ name: category, collections: [collection] });
  }
  return { alone, categories: categories.sort((a, b) => a.name.localeCompare(b.name)) };
}
