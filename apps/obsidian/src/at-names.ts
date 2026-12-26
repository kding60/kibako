// "@pri" in a note: what is being typed, and the notes it could be. No Obsidian here.
import { fenceTracker } from "@core/vault";

/** Whether the last line of this is prose: not a property, nor in a block of code. */
export function endsInProse(before: string): boolean {
  const lines = before.split("\n");
  if (/^---\s*$/.test(lines[0] ?? "") && !lines.slice(1, -1).some((line) => /^(?:---|\.\.\.)\s*$/.test(line)))
    return false;
  const fenced = fenceTracker();
  let code = false;
  for (const line of lines) code = fenced(line);
  return !code;
}

/** The name being typed after an @ and where the @ is; null in an address, a link or code. */
export function nameAt(before: string): { at: number; query: string } | null {
  const m = /(?:^|[\s("“‘\p{Lo}])@((?!\s)[^@[\]|`]{0,40})$/u.exec(before);
  if (!m || before.split("`").length % 2 === 0) return null;
  const query = m[1] ?? "";
  return { at: before.length - query.length - 1, query };
}

interface Candidate {
  titles: string[];
  aliases: string[];
  archived: boolean;
  first: boolean;
  type: { id: string };
}

export interface Match<C> {
  note: C;
  /** What it goes by that fits. */
  name: string;
}

/** Of one type, before the others have had their turn: hundreds of problems must not hide one person. */
const OF_ONE_TYPE = 3;

export const folded = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The notes with a name that has a word starting like this, once it has a letter ("@7" is a time). Names that
 * start like it themselves come first, the ticked ones ahead of the others, and the archived last.
 */
export function matching<C extends Candidate>(notes: readonly C[], query: string, most: number): Match<C>[] {
  const wanted = folded(query);
  if (!/\p{L}/u.test(wanted)) return [];
  const found = notes
    .flatMap((note) => {
      const names = [...note.titles, ...note.aliases].map((name) => ({ name, words: folded(name) }));
      const start = names.find(({ words }) => words.startsWith(wanted));
      const fits = start ?? names.find(({ words }) => words.includes(` ${wanted}`));
      const order = (note.archived ? 4 : 0) + (start ? 0 : 2) + (note.first ? 0 : 1);
      return fits ? [{ note, name: fits.name, order }] : [];
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "en", { numeric: true }));
  const seen = new Map<string, number>();
  const turn = new Map(
    found.map((match) => {
      const { id } = match.note.type;
      const before = seen.get(id) ?? 0;
      seen.set(id, before + 1);
      return [match, before < OF_ONE_TYPE ? 0 : 1];
    }),
  );
  return found
    .sort((a, b) => (turn.get(a) ?? 0) - (turn.get(b) ?? 0))
    .slice(0, most)
    .map(({ note, name }) => ({ note, name }));
}

/** Looks like somebody's name, written out: enough to offer a new note, and safe as the name of a file. */
export const isName = (query: string): boolean =>
  /^\p{Lu}[\p{L}\p{M}'’-]+(?: \p{Lu}[\p{L}\p{M}'’-]*){0,2}$|^\p{Lo}{2,10}$/u.test(query);
