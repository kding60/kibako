// How the person has arranged the sidebar: which sections are closed, and the order of the sections and of
// what is in each. No Obsidian here.

export interface Arrangement {
  /** Sections that show their heading only. */
  closed: string[];
  sections: string[];
  /** By section. */
  items: Record<string, string[]>;
}

export const UNARRANGED: Arrangement = { closed: [], sections: [], items: {} };

/** The sections that are not a category. */
export const PINNED = "pinned";
export const COLLECTIONS = "collections";
export const OTHER = "other";
/** "Study" and "study" are one category. */
export const sectionOf = (category: string) => `category:${category.toLowerCase()}`;
export const itemOf = (type: { id: string }) => `type:${type.id}`;
/** A note by itself: a pin, or one at the top of the vault. */
export const noteOf = (path: string) => `note:${path}`;
export const notesOf = (category: string) => `notes:${category.toLowerCase()}`;

/** `first` as it is, and each of `rest` that is not in it right after the one it follows in `rest`. */
function weave(first: readonly string[], rest: readonly string[]): string[] {
  const out = [...new Set(first)];
  rest.forEach((key, i) => {
    if (!out.includes(key)) out.splice(i === 0 ? 0 : out.indexOf(rest[i - 1] ?? "") + 1, 0, key);
  });
  return out;
}

/** In the person's order; what they have not placed yet, such as a new type, stands where it would without one. */
export function inOrder<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  chosen: readonly string[] = [],
): T[] {
  const usual = items.map(keyOf);
  const order = weave(
    chosen.filter((key) => usual.includes(key)),
    usual,
  );
  return [...items].sort((a, b) => order.indexOf(keyOf(a)) - order.indexOf(keyOf(b)));
}

/**
 * The arrangement with these in this order: the items of one section, or with null the sections. What is not
 * there now keeps its place for when it is again, as a type does while its file has a mistake.
 */
export function placed(now: Arrangement, section: string | null, keys: readonly string[]): Arrangement {
  if (section === null) return { ...now, sections: weave(keys, now.sections) };
  return { ...now, items: { ...now.items, [section]: weave(keys, now.items[section] ?? []) } };
}

export function toggled(now: Arrangement, section: string): Arrangement {
  const closed = now.closed.filter((key) => key !== section);
  return { ...now, closed: closed.length < now.closed.length ? closed : [...closed, section] };
}

const withPins = (now: Arrangement, keys: string[]): Arrangement => ({
  ...now,
  items: { ...now.items, [PINNED]: keys },
});

/** The notes the person pinned, in their order. One that is gone stays, since a sync can bring it back. */
export const pinsOf = ({ items }: Arrangement): string[] =>
  (items[PINNED] ?? []).map((key) => key.slice(noteOf("").length));

export const isPinned = ({ items }: Arrangement, path: string) =>
  items[PINNED]?.includes(noteOf(path)) === true;

/** Pins the note below the others, with the list open to show it, or takes it out. */
export function pinToggled(now: Arrangement, path: string): Arrangement {
  const keys = now.items[PINNED] ?? [];
  if (isPinned(now, path))
    return withPins(
      now,
      keys.filter((key) => key !== noteOf(path)),
    );
  return { ...withPins(now, [...keys, noteOf(path)]), closed: now.closed.filter((key) => key !== PINNED) };
}

/** Pins go with a note that gets another name or folder. The same object when none does. */
export function pinsMoved(now: Arrangement, from: string, to: string): Arrangement {
  if (!isPinned(now, from)) return now;
  const keys = (now.items[PINNED] ?? []).map((key) => (key === noteOf(from) ? noteOf(to) : key));
  return withPins(now, [...new Set(keys)]);
}

/** Everything Kibako lists, with the categories and the collections in the person's order. */
export function arranged<
  T extends { type: { id: string } },
  L extends { alone: T[]; categories: { name: string; collections: T[] }[] },
>(listing: L, now: Arrangement): L {
  const ordered = (collections: T[], section: string) =>
    inOrder(collections, (c) => itemOf(c.type), now.items[section]);
  return {
    ...listing,
    alone: ordered(listing.alone, COLLECTIONS),
    categories: inOrder(listing.categories, (c) => sectionOf(c.name), now.sections).map((c) => ({
      ...c,
      collections: ordered(c.collections, sectionOf(c.name)),
    })),
  };
}

interface Box {
  top: number;
  height: number;
}

/** Where the box at `from` lands when it is moved down by `by`: past each one whose middle its edge has crossed. */
export function landing(boxes: readonly Box[], from: number, by: number): number {
  const box = boxes[from];
  if (!box) return from;
  const top = box.top + by;
  let to = from;
  boxes.forEach((other, i) => {
    const middle = other.top + other.height / 2;
    if (i > from && top + box.height > middle) to = i;
    if (i < to && i < from && top < middle) to = i;
  });
  return to;
}

export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
