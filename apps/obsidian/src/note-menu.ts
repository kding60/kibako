import type { VaultType } from "@core/vault";
import { Menu, Notice, type TFile } from "obsidian";
import type { Host } from "./ui.tsx";

/**
 * Obsidian's own menu for a file, where it was asked for: open, rename, move, delete and whatever other
 * plugins add, as on the cards Obsidian draws. Its file list adds the copy by itself, so it is added here.
 */
export function showNoteMenu(host: Host, file: TFile, event: MouseEvent): void {
  const { app, store } = host;
  const menu = Menu.forEvent(event);
  if (store.typeAt(file.path))
    menu.addItem((item) =>
      item
        .setSection("action")
        .setTitle("Edit note")
        .setIcon("pencil")
        .onClick(() => host.openMarkdown(app.workspace.getLeaf(false), file.path)),
    );
  menu.addItem((item) =>
    item
      .setSection("action")
      .setTitle("Make a copy")
      .setIcon("files")
      .onClick(() => void copy(host, file)),
  );
  app.workspace.trigger("file-menu", menu, file, "kibako-context-menu");
}

/** For a collection, a category or a folder, as Obsidian's file list has for a folder: what can be started there. */
export function showPlaceMenu(
  host: Host,
  { type, folder }: { type: VaultType | null; folder: string | null },
  event: MouseEvent,
): void {
  const menu = Menu.forEvent(event);
  if (type)
    menu.addItem((item) =>
      item
        .setSection("action-primary")
        .setTitle(`New ${type.noun}`)
        .setIcon("plus")
        .onClick(() => host.newNoteOf(type)),
    );
  if (folder !== null)
    menu.addItem((item) =>
      item
        .setSection("action-primary")
        .setTitle("New note")
        .setIcon("square-pen")
        .onClick(() => host.newIn(folder)),
    );
}

async function copy({ app: { vault } }: Host, file: TFile): Promise<void> {
  const free = (n: number): string => {
    const path = `${file.path.slice(0, -(file.extension.length + 1))} ${n}.${file.extension}`;
    return vault.getAbstractFileByPath(path) ? free(n + 1) : path;
  };
  try {
    const made = await vault.copy(file, free(1));
    new Notice(`Made “${made.basename}”`);
  } catch (error) {
    new Notice(`That didn’t work: ${error instanceof Error ? error.message : String(error)}`);
  }
}
