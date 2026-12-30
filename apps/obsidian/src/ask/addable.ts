// The vault's notes and folders for "@" in the box: what there is, and what goes to the assistant of each.
import type { VaultType } from "@core/vault";
import type { App, TFile } from "obsidian";
import type { Store } from "../store.ts";
import { aboutNote, addedNoteInWords, folderInWords, wholeOnes } from "./open-now.ts";
import { named, type Place } from "./places.ts";

export function addable(
  app: Pick<App, "vault">,
  store: Pick<Store, "linkable" | "ordinaryNotes" | "scratchpad" | "isArchived" | "typeAt" | "readAll">,
  /** What is still being written in an editor. */
  save: (file: TFile) => Promise<unknown>,
) {
  /** From Obsidian's own index. Of the notes without a type, not templates nor those in folders the person hides. */
  const every = (): { file: TFile; type: VaultType | null; also: string[]; archived: boolean }[] => {
    const typed = store.linkable().map(({ file, type, titles, aliases, archived }) => ({
      file,
      type,
      also: [...titles, ...aliases],
      archived,
    }));
    const scratchpad = store.scratchpad();
    const others = [
      ...store.ordinaryNotes().filter((file) => !file.path.startsWith("_")),
      // It is never found by the assistant itself, so this is how the person gives it.
      ...(scratchpad ? [scratchpad] : []),
    ].map((file) => ({ file, type: null, also: [], archived: store.isArchived(file) }));
    return [...typed, ...others];
  };

  const places = (): Place[] => {
    const notes = every();
    const folders = new Map<string, { count: number; changed: number }>();
    for (const { file, archived } of notes) {
      if (archived) continue;
      const parts = file.path.split("/").slice(0, -1);
      for (const at of parts.keys()) {
        const path = parts.slice(0, at + 1).join("/");
        const { count = 0, changed = 0 } = folders.get(path) ?? {};
        folders.set(path, { count: count + 1, changed: Math.max(changed, file.stat.mtime) });
      }
    }
    return named([
      ...[...folders].map(([path, { count, changed }]) => ({
        kind: "folder" as const,
        path,
        also: [],
        about: count === 1 ? "1 note" : `${count} notes`,
        icon: "folder",
        archived: false,
        changed,
      })),
      ...notes.map(({ file, type, also, archived }) => ({
        kind: "note" as const,
        path: file.path,
        also,
        about: `${type?.name ?? (file.parent?.path.replace(/^\/$/, "") || "Note")}${archived ? ", archived" : ""}`,
        icon: type?.icon ?? "file-text",
        archived,
        changed: file.stat.mtime,
      })),
    ]);
  };

  const placeInWords = async ({ kind, path, name }: Place): Promise<{ words: string; about: string }> => {
    const read = async (file: TFile) => {
      await save(file);
      return app.vault.read(file);
    };
    if (kind === "note") {
      const file = app.vault.getFileByPath(path);
      if (!file) throw new Error(`${path} is gone`);
      const text = await read(file);
      return { words: addedNoteInWords(path, store.typeAt(path), text), about: aboutNote(name, text) };
    }
    const files = every()
      .filter(({ file, archived }) => !archived && file.path.startsWith(`${path}/`))
      .map((note) => ({ ...note, size: note.file.stat.size }))
      .sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);
    if (files.length === 0) throw new Error(`${path} is gone`);
    const fits = wholeOnes(files).length === files.length;
    // Of a note with a type the assistant can always read the rest; of another this may be all it gets.
    const whole = wholeOnes(fits ? files : files.filter(({ type }) => type === null));
    const listed = fits ? [] : files.filter(({ type }) => type !== null);
    const records = (await store.readAll(listed.map(({ file }) => file))).map((note) => note.record);
    const types = [...new Set(listed.map(({ type }) => type))].filter((type) => type !== null);
    const paths = new Set([...whole.map(({ file }) => file.path), ...records.map(({ id }) => id)]);
    const words = folderInWords(path, {
      whole: await Promise.all(
        whole.map(async ({ file, type }) => ({ path: file.path, type, text: await read(file) })),
      ),
      lists: types.map((type) => ({ type, records: records.filter((r) => r.type === type.id) })),
      named: files.map(({ file }) => file.path).filter((of) => !paths.has(of)),
    });
    const count = files.length === 1 ? "1 note" : `${files.length} notes`;
    return { words, about: `${name} (${fits ? count : `${count}, in part`})` };
  };

  return { places, placeInWords };
}
