// Draws one collection or one note with the plugin's own components. Bundled for a browser by preview.ts.
import { imageFinder, noteTypeOf, parseNote, parseTypeFile, typeIdAt } from "@core/vault";
import { createRoot } from "react-dom/client";
import type { LoadedNote } from "../../src/store.ts";
import { Collection, type Host, NotePage, noteHref, Root } from "../../src/ui.tsx";

export interface Vault {
  /** Where the vault's files are, as an address. */
  base: string;
  texts: [path: string, text: string][];
  others: string[];
}

declare global {
  interface Window {
    /** `what`: a type ("recipe") or a note's path. */
    draw: (vault: Vault, what: string) => void;
  }
}

window.draw = (vault, what) => {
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
  if (!own && !note) throw new Error(`"${what}" is not a type, nor the path of a note that has one`);

  const nothing = () => {};
  const host = {
    app: {},
    store: { suggestions: [], types: new Map(types.map((t) => [t.id, t])), collections: () => [] },
    // As in Obsidian the buttons are enabled, but nothing here is saved.
    actions: { detailHref: noteHref, patchField: async () => ({ ok: true }) },
    browse: new Map(),
    matchTheme: false,
  } as unknown as Host;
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
      ) : null}
    </Root>,
  );
};
