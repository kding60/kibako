// Draws one collection or one note with the plugin's own components. Bundled for a browser by preview.ts.
import {
  headingWords,
  imageFinder,
  noteTypeOf,
  parseNote,
  parseTypeFile,
  partsOf,
  typeIdAt,
} from "@core/vault";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { commonHeadings, dayName, type Entry, entriesOf } from "../../src/daily-notes.ts";
import { Journal } from "../../src/journal.tsx";
import type { Day, LoadedNote } from "../../src/store.ts";
import { Collection, type Host, NotePage, noteHref, Root } from "../../src/ui.tsx";

export interface Vault {
  /** Where the vault's files are, as an address. */
  base: string;
  texts: [path: string, text: string][];
  others: string[];
}

declare global {
  interface Window {
    /** `what`: a type ("recipe"), a note's path, "journal" or "journal:" and a heading. */
    draw: (vault: Vault, what: string) => Promise<void>;
  }
}

/** The made-up daily notes, as the Journal draws them. */
async function drawJournal(host: Host, vault: Vault, chosen: string | null): Promise<ReactNode> {
  const days = vault.texts
    .flatMap(([path, text]) => {
      const date = dayName(path, "journal");
      return date ? [{ file: { path }, date, text }] : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const headings = commonHeadings(
    days.map((d) => [...d.text.matchAll(/^##? (.+)$/gm)].map((m) => headingWords(m[1] ?? ""))),
  );
  const found = await entriesOf(days, chosen, 30, async (d) => partsOf(d.text));
  return (
    <Journal
      host={host}
      entries={found.entries as unknown as Entry<Day>[]}
      more={found.more}
      headings={headings}
      heading={chosen}
      choose={() => {}}
      showMore={() => {}}
    />
  );
}

window.draw = async (vault, what) => {
  const types = vault.texts.flatMap(([path, text]) => {
    const id = typeIdAt(path);
    const type = id && parseTypeFile(id, text).type;
    return type ? [type] : [];
  });
  const find = imageFinder(vault.others);
  const notes = vault.texts.flatMap(([path, text]): LoadedNote[] => {
    const type = types.find((t) => t.id === noteTypeOf(text));
    if (!type || typeIdAt(path)) return [];
    const parsed = parseNote(type, text, {
      fileName: path.replace(/^.*\/|\.md$/g, ""),
      resolveImage: (target) => {
        const [file] = find(target, path);
        return file ? { src: vault.base + encodeURI(file) } : null;
      },
    });
    const record = { id: path, type: type.id, title: parsed.title, data: parsed.data };
    return [{ ...parsed, type, record }];
  });
  const own = types.find((t) => t.id === what);
  const note = notes.find((n) => n.record.id === what);
  const [page, chosen = null] = what.split(":");
  if (!own && !note && page !== "journal")
    throw new Error(`"${what}" is not a type, nor the path of a note that has one`);

  const nothing = () => {};
  const host = {
    app: {},
    store: { suggestions: [], types: new Map(types.map((t) => [t.id, t])), collections: () => [] },
    // As in Obsidian the buttons are enabled, but nothing here is saved.
    actions: { detailHref: noteHref, patchField: async () => ({ ok: true }) },
    browse: new Map(),
    matchTheme: false,
  } as unknown as Host;
  const journal = page === "journal" ? await drawJournal(host, vault, chosen) : null;
  createRoot(document.getElementById("pane") as HTMLElement).render(
    <Root host={host} path={what}>
      {own ? (
        <Collection
          host={host}
          groups={[{ heading: null, notes: notes.filter((n) => n.type === own) }]}
          skipped={0}
          own={own}
        />
      ) : note ? (
        <NotePage host={host} note={note} edit={nothing} />
      ) : (
        journal
      )}
    </Root>,
  );
};
