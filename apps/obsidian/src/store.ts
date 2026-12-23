// The vault as Kibako records: types from `_types/`, notes parsed when shown and kept until they change.
import {
  applyChange,
  type EditResult,
  noteTypeOf,
  type Problem,
  parseNote,
  parseSuggestion,
  parseTypeFile,
  SUGGESTIONS_FOLDER,
  type Suggestion,
  setCheckbox,
  setTaskDone,
  TYPE_PROPERTY,
  TYPES_FOLDER,
  type VaultNote,
  type VaultType,
} from "@core/vault";
import { type App, TFile } from "obsidian";
import type { ViewRecord } from "@/components/views/types";
import { registerImage } from "./shims/media-urls.ts";

export interface LoadedNote extends VaultNote {
  type: VaultType;
  record: ViewRecord;
}

/** Why a note cannot be shown: its type is missing, or its type file has problems. */
export interface Unreadable {
  type: null;
  typeId: string;
  problems: Problem[];
}

/** A change an assistant suggested, and the file that holds it. */
export interface WaitingSuggestion extends Suggestion {
  file: string;
}

/** A type and the notes that name it, by title. */
export interface TypeCollection {
  type: VaultType;
  files: TFile[];
}

export class Store {
  types = new Map<string, VaultType>();
  /** Problems of type files that could not be used, by type name. */
  broken = new Map<string, Problem[]>();
  /** Oldest first. */
  suggestions: WaitingSuggestion[] = [];
  private cache = new Map<string, { mtime: number; note: LoadedNote }>();

  constructor(private app: App) {}

  isTypeFile(path: string): boolean {
    return path.startsWith(`${TYPES_FOLDER}/`) && path.endsWith(".md");
  }

  async loadTypes(): Promise<void> {
    const types = new Map<string, VaultType>();
    const broken = new Map<string, Problem[]>();
    for (const file of this.app.vault.getMarkdownFiles().filter((f) => this.isTypeFile(f.path))) {
      const { type, problems } = parseTypeFile(file.basename, await this.app.vault.cachedRead(file));
      if (type) types.set(type.id, type);
      else broken.set(file.basename, problems);
    }
    this.types = types;
    this.broken = broken;
    this.cache.clear();
  }

  isSuggestionFile(path: string): boolean {
    return path.startsWith(`${SUGGESTIONS_FOLDER}/`) && path.endsWith(".md");
  }

  async loadSuggestions(): Promise<void> {
    const files = this.app.vault.getMarkdownFiles().filter((f) => this.isSuggestionFile(f.path));
    const read = await Promise.all(
      files.map(async (f) => ({ path: f.path, s: parseSuggestion(await this.app.vault.cachedRead(f)) })),
    );
    this.suggestions = read
      .flatMap(({ path, s }) => (s ? [{ ...s, file: path }] : []))
      .sort((a, b) => a.made.localeCompare(b.made));
  }

  /** Make the suggested change, then put the suggestion in the trash. Refused when the lines have changed. */
  async approve(suggestion: WaitingSuggestion): Promise<EditResult> {
    const { note, change } = suggestion;
    const file = this.app.vault.getAbstractFileByPath(note);
    if (!(file instanceof TFile))
      return { ok: false, message: `“${note}” is not there any more. It may have been moved.` };
    if (change) {
      const result = await this.edit(note, (text) => applyChange(text, change));
      if (!result.ok) return result;
    } else await this.app.fileManager.trashFile(file);
    await this.reject(suggestion);
    return { ok: true, text: "" };
  }

  async reject(suggestion: WaitingSuggestion): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(suggestion.file);
    if (file) await this.app.fileManager.trashFile(file);
  }

  /** The type a note names, from Obsidian's own index (no file read). */
  typeIdOf(file: TFile): string | null {
    const id: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.[TYPE_PROPERTY];
    return typeof id === "string" ? id : null;
  }

  /** Every type with its notes, A to Z, from Obsidian's own index (no file read). */
  collections(): TypeCollection[] {
    const byType = new Map([...this.types.keys()].map((id): [string, TFile[]] => [id, []]));
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (file.path.startsWith("_")) continue;
      byType.get(this.typeIdOf(file) ?? "")?.push(file);
    }
    return [...this.types.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((type) => ({ type, files: byType.get(type.id) ?? [] }));
  }

  typeAt(path: string): VaultType | null {
    const file = this.app.vault.getAbstractFileByPath(path);
    return (file instanceof TFile && this.types.get(this.typeIdOf(file) ?? "")) || null;
  }

  /** The notes of these files that can be shown, in the same order. */
  async readAll(files: readonly TFile[]): Promise<LoadedNote[]> {
    const read = await Promise.all(files.map((f) => this.read(f)));
    return read.filter((n): n is LoadedNote => n !== null && n.type !== null);
  }

  /** An image that is added later must show up, so images are looked up again whenever files come and go. */
  forgetNotes(): void {
    this.cache.clear();
  }

  async read(file: TFile): Promise<LoadedNote | Unreadable | null> {
    const cached = this.cache.get(file.path);
    if (cached?.mtime === file.stat.mtime) return cached.note;
    const { mtime } = file.stat;
    const text = await this.app.vault.cachedRead(file);
    const id = noteTypeOf(text);
    if (id === null) return null;
    const type = this.types.get(id);
    if (!type) return { type: null, typeId: id, problems: this.broken.get(id) ?? [] };
    const parsed = parseNote(type, text, {
      fileName: file.basename,
      resolveImage: (target) => this.image(target, file.path),
    });
    const note: LoadedNote = {
      ...parsed,
      type,
      record: {
        id: file.path,
        packType: id,
        title: parsed.title,
        data: parsed.data,
        createdAt: new Date(file.stat.ctime),
        updatedAt: new Date(mtime),
      },
    };
    this.cache.set(file.path, { mtime, note });
    return note;
  }

  private image(target: string, from: string): { src: string } | null {
    if (/^https?:\/\//i.test(target)) return { src: registerImage(target) };
    const file = this.app.metadataCache.getFirstLinkpathDest(target.split("#")[0] ?? target, from);
    return file ? { src: registerImage(this.app.vault.getResourcePath(file)) } : null;
  }

  /** Apply a one-line edit to the note as it is on disk now; nothing is written when it is refused. */
  private async edit(path: string, change: (text: string) => EditResult): Promise<EditResult> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return { ok: false, message: "That note is not there any more." };
    let result: EditResult = { ok: false, message: "Nothing changed." };
    await this.app.vault.process(file, (text) => {
      result = change(text);
      return result.ok ? result.text : text;
    });
    return result;
  }

  /** The views' one write: a checkbox property, or a task list with one task ticked differently. */
  async patch(note: LoadedNote, fieldRef: string, value: unknown): Promise<EditResult> {
    const key = fieldRef.slice("data.".length);
    const { type, record } = note;
    if (typeof value === "boolean" && type.fields.some((f) => f.key === key && f.type === "checkbox")) {
      return this.edit(record.id, (text) => setCheckbox(text, key, value));
    }
    const before = record.data[key];
    if (Array.isArray(value) && Array.isArray(before) && value.length === before.length) {
      const index = value.findIndex((item, i) => item?.done !== before[i]?.done);
      const task = value[index] as { what: string; done: boolean } | undefined;
      if (task)
        return this.edit(record.id, (text) => setTaskDone(type, text, key, index, task.what, task.done));
    }
    return { ok: false, message: "That can only be changed in the note itself." };
  }
}
