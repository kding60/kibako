// Draws one collection or one note with the plugin's own components. Bundled for a browser by preview.ts.
import {
  firstLine,
  headingWords,
  imageFinder,
  noteTypeOf,
  parseNote,
  parseTypeFile,
  partsOf,
  typeIdAt,
  type VaultType,
} from "@core/vault";
import { type Look, readLook } from "@core/vault/view";
import type { TFile } from "obsidian";
import { type ReactNode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { UNARRANGED } from "../../src/arrangement.ts";
import { byCategory, placeOfNote } from "../../src/categories.ts";
import { commonHeadings, dayName, type Entry, entriesOf } from "../../src/daily-notes.ts";
import { Journal } from "../../src/journal.tsx";
import { NoteList } from "../../src/other-view.tsx";
import { Sidebar } from "../../src/sidebar-view.tsx";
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
    /** `what`: a type ("recipe") and how to see it ("recipe:list+compact"), a note's path, "sidebar", "journal" or "journal:" and a heading. */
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

const fileOf = (path: string) => ({
  path,
  basename: path.replace(/^.*\/|\.md$/g, ""),
  stat: { mtime: Date.now() - 86_400_000 },
});

/** The made-up notes without a type in this one's folder. */
function besides(vault: Vault, types: VaultType[], own: VaultType) {
  return vault.texts.flatMap(([path, text]) => {
    if (path.startsWith("_") || noteTypeOf(text) !== null || dayName(path, "journal")) return [];
    const place = placeOfNote(path, types);
    if (!place || !("type" in place) || place.type !== own) return [];
    return [{ file: fileOf(path) as TFile, line: firstLine(text), archived: false }];
  });
}

/** The sidebar over the made-up vault; what is moved or closed stays so until the page goes. */
function SidebarPreview({ host, vault, types }: { host: Host; vault: Vault; types: VaultType[] }) {
  const [sidebar, arrangeSidebar] = useState(UNARRANGED);
  const files = vault.texts
    .filter(([path]) => !path.startsWith("_"))
    .map(([path, text]) => ({ ...fileOf(path), id: noteTypeOf(text) }));
  const collections = [...types]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((type) => ({ type, files: files.filter((f) => f.id === type.id), archived: [] }));
  const others = files.filter(
    (f) => !types.some((t) => t.id === f.id) && dayName(f.path, "journal") === null,
  );
  const store = {
    ...host.store,
    days: () => files.filter((f) => dayName(f.path, "journal")),
    listing: () => byCategory(collections, others),
    inboxFolder: () => (others.some((f) => f.path.startsWith("inbox/")) ? "inbox" : null),
  };
  const shown = { ...host, store, sidebar, arrangeSidebar, current: "type:idea" } as unknown as Host;
  return (
    <div
      className="workspace-leaf-content"
      data-type="kibako-sidebar"
      // Obsidian's own surface, which the sidebar stands on.
      style={{ background: "var(--kibako-rail-surface)" }}
    >
      <Root host={shown} path="">
        <Sidebar host={shown} />
      </Root>
    </div>
  );
}

/** A collection with what was chosen under Display; "display" opens that menu. */
function CollectionPreview(props: {
  host: Host;
  own: VaultType;
  notes: LoadedNote[];
  beside: ReturnType<typeof besides>;
  words: string[];
}) {
  const { host, own, notes, beside, words } = props;
  const said = (...some: string[]) => some.find((word) => words.includes(word));
  const [look, onLook] = useState<Look>(() =>
    readLook(
      (key) =>
        ({
          layout: said("cards", "list", "table"),
          cardSize: said("small", "large"),
          rowSpacing: said("compact"),
          pictures: !words.includes("bare"),
        })[key],
    ),
  );
  useEffect(() => {
    if (words.includes("display")) document.querySelector<HTMLElement>("[aria-haspopup=dialog]")?.click();
  }, [words]);
  return (
    <Collection
      host={host}
      groups={[{ heading: null, notes }]}
      skipped={0}
      own={own}
      look={look}
      onLook={onLook}
    >
      {beside.length > 0 ? (
        <NoteList
          host={host}
          title="Notes"
          list={{ rows: beside, count: beside.length, archived: 0 }}
          showAll={() => {}}
        />
      ) : null}
    </Collection>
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
  const [page, chosen = null] = what.split(":");
  const own = types.find((t) => t.id === page);
  const note = notes.find((n) => n.record.id === what);
  if (!own && !note && page !== "journal" && page !== "sidebar")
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
  const root = createRoot(document.getElementById("pane") as HTMLElement);
  if (page === "sidebar") return root.render(<SidebarPreview host={host} vault={vault} types={types} />);
  root.render(
    <Root host={host} path={what}>
      {own ? (
        <CollectionPreview
          host={host}
          own={own}
          notes={notes.filter((n) => n.type === own)}
          beside={besides(vault, types, own)}
          words={chosen?.split("+") ?? []}
        />
      ) : note ? (
        <NotePage host={host} note={note} edit={nothing} />
      ) : (
        journal
      )}
    </Root>,
  );
};
