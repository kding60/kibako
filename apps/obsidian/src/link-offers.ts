// The notes a link could be to while a section of a page is written: after @ as in any note, or after [[.
import type { App } from "obsidian";
import { endsInProse, matching, nameAt } from "./at-names.ts";
import type { Offered } from "./section-editor.ts";
import type { Store } from "./store.ts";

const SHOWN = 8;

export function linkOffers(app: App, store: Store, withAt: () => boolean) {
  const everyNote = () => {
    const typed = store.linkable();
    const known = new Set(typed.map((note) => note.file));
    const plain = app.vault
      .getMarkdownFiles()
      .filter((file) => !known.has(file))
      .map((file) => ({
        file,
        type: { id: "", name: "Note" },
        titles: [file.basename],
        aliases: [] as string[],
        archived: false,
        first: false,
      }));
    return { typed, all: [...typed, ...plain] };
  };
  /** Read once for each link, not at every key. */
  let read: { of: string; notes: ReturnType<typeof everyNote> } | null = null;
  return (before: string, path: string): Offered | null => {
    if (!store.ready) return null;
    const line = before.slice(before.lastIndexOf("\n") + 1);
    const start = before.length - line.length;
    const open = /\[\[([^\][|]*)$/.exec(line);
    const at = open ? null : withAt() ? nameAt(line) : null;
    const found = open ? { at: open.index, query: open[1] ?? "" } : at;
    if (!found || !endsInProse(before)) return null;
    const of = `${path}:${start + found.at}`;
    if (found.query === "" || read?.of !== of) read = { of, notes: everyNote() };
    const from = open ? read.notes.all : read.notes.typed;
    const options = matching(
      from.filter((note) => note.file.path !== path),
      found.query,
      SHOWN,
    ).map(({ note, name }) => ({
      name,
      about: note.archived ? `${note.type.name}, archived` : note.type.name,
      link: app.fileManager.generateMarkdownLink(note.file, path, undefined, name),
    }));
    return options.length > 0 ? { at: start + found.at, options } : null;
  };
}
