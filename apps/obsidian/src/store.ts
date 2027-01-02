// The vault as Kibako records: types from `_types/`, notes parsed when shown and kept until they change.
import {
  ARCHIVED_PROPERTY,
  applyChange,
  canDelete,
  type EditResult,
  firstLine,
  firstWords,
  headingWords,
  INBOX,
  isLeftOut,
  isScratchpad,
  labelOf,
  languageAt,
  noteTypeOf,
  type Part,
  type Problem,
  parseNote,
  parseSuggestion,
  parseTypeFile,
  partsOf,
  readProperties,
  SUGGESTIONS_FOLDER,
  type Suggestion,
  setArchived,
  setLogDay,
  setNoteType,
  setProperty,
  setSection,
  setTaskDone,
  setTaskDue,
  setTitle,
  splitNote,
  TYPE_PROPERTY,
  typeIdAt,
  type VaultNote,
  type VaultType,
  type WriteResult,
  wordsAround,
} from "@core/vault";
import { getField } from "@core/vault/view";
import type { ViewRecord, WriteResult as Written } from "@core/views";
import { type App, moment, normalizePath, TFile, TFolder } from "obsidian";
import { byCategory, type Category, placeOfNote, type WithNotes } from "./categories.ts";
import {
  commonHeadings,
  DAY_FORMAT,
  type DailyNotes,
  dayName,
  filledIn,
  sameHeading,
} from "./daily-notes.ts";
import { isInbox, topFolder } from "./other-notes.ts";

/** A title as a file's name, without what a phone or another computer would refuse. */
export const fileNameOf = (title: string): string =>
  title
    .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s._]+|[\s.]+$/g, "")
    .slice(0, 120)
    .trim();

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
  /** When it is about lines of code: what they are written in, "" when the note doesn't say. */
  language?: string;
}

/** A type and the notes that name it, by title. */
export interface TypeCollection {
  type: VaultType;
  files: TFile[];
  /** Those the person has put away: only the collection itself lists them, when asked to. */
  archived: TFile[];
}

/** A daily note. */
export interface Day {
  file: TFile;
  /** YYYY-MM-DD */
  date: string;
}

/** Everything Kibako lists: each note is in one of these, once. */
export interface Listing {
  /** The collections in no category. */
  alone: WithNotes<TypeCollection, TFile>[];
  categories: Category<TypeCollection, TFile>[];
  /** The notes in the inbox, unless the folder is a collection's or a category's. */
  inbox: TFile[];
  /** The notes in no collection and in no folder of these, without the days of the journal. */
  others: TFile[];
}

/** A note that links to another, and what it says there. */
export interface LinkedNote {
  file: TFile;
  /** null for one that is in no collection. */
  note: LoadedNote | null;
  /** The words around the link, or the property that holds it; "" when there are none. */
  words: string;
}

/** A day of the journal that links to a note, and what it says there. */
export interface LinkedDay {
  day: Day;
  words: string;
}

/** Some of them, and how many there are. */
export interface Some<T> {
  total: number;
  items: T[];
}

/** A note that can be linked by typing its name. */
export interface Linkable {
  file: TFile;
  type: VaultType;
  /** Its file's name, and its title where that is another. */
  titles: string[];
  /** Other names the person gave it, in Obsidian's own property. */
  aliases: string[];
  archived: boolean;
  /** Ticked as one of those its collection leads with. */
  first: boolean;
}

/** A property that may be one name or several. */
const namesIn = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [])
    .filter((name): name is string => typeof name === "string")
    .map((name) => name.trim())
    .filter(Boolean);

/** A note as it is and as it would be. Without a type both are null, and there are only the words. */
export interface Compared {
  before: string;
  after: string;
  was: LoadedNote | null;
  is: LoadedNote | null;
  /** Why the change can't be made any more; then `after` is the note as it is. */
  refused: string | null;
}

export class Store {
  /** Types and suggestions have been read once; before that, views draw nothing rather than something wrong. */
  ready = false;
  types = new Map<string, VaultType>();
  /** Problems of type files that could not be used, by type name. */
  broken = new Map<string, Problem[]>();
  /** Oldest first. */
  suggestions: WaitingSuggestion[] = [];
  /** Folders whose ordinary notes the person keeps out of Kibako. */
  hiddenFolders: string[] = [];
  private cache = new Map<string, { mtime: number; note: LoadedNote }>();
  private lines = new Map<string, { mtime: number; line: string }>();
  private openings = new Map<string, { mtime: number; words: string }>();
  private parts = new Map<string, { mtime: number; parts: Part[] }>();
  /** The date each path stands for in Daily notes' settings, which `of` holds; null for none. */
  private dates = { of: "", at: new Map<string, string | null>() };

  constructor(private app: App) {}

  isTypeFile(path: string): boolean {
    return typeIdAt(path) !== null;
  }

  async loadTypes(): Promise<void> {
    const types = new Map<string, VaultType>();
    const broken = new Map<string, Problem[]>();
    const files = this.app.vault.getMarkdownFiles().filter((f) => this.isTypeFile(f.path));
    const texts = await Promise.all(files.map((f) => this.app.vault.cachedRead(f)));
    files.forEach((file, i) => {
      const { type, problems } = parseTypeFile(file.basename, texts[i] ?? "");
      if (type) types.set(type.id, type);
      else broken.set(file.basename, problems);
    });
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
      files.map(async (f) => {
        const s = parseSuggestion(await this.app.vault.cachedRead(f));
        const note = s?.change ? this.app.vault.getAbstractFileByPath(s.note) : null;
        const language =
          s?.change && note instanceof TFile
            ? languageAt(await this.app.vault.cachedRead(note), s.change.before)
            : null;
        return { path: f.path, s: s && { ...s, ...(language === null ? {} : { language }) } };
      }),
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
    } else {
      const allowed = canDelete(await this.app.vault.read(file), suggestion);
      if (!allowed.ok) return allowed;
      await this.app.fileManager.trashFile(file);
    }
    await this.reject(suggestion);
    return { ok: true, text: "" };
  }

  /** What a suggested change would make of its note. */
  async compare(file: TFile, { change }: WaitingSuggestion): Promise<Compared> {
    const before = await this.app.vault.cachedRead(file);
    const result = change ? applyChange(before, change) : { ok: true as const, text: before };
    const after = result.ok ? result.text : before;
    const [was, is] = [this.parse(file, before), this.parse(file, after)];
    const typed = was?.type && is?.type ? { was, is } : { was: null, is: null };
    return { before, after, ...typed, refused: result.ok ? null : result.message };
  }

  async reject(suggestion: WaitingSuggestion): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(suggestion.file);
    if (file) await this.app.fileManager.trashFile(file);
  }

  /** The type a note names, from Obsidian's own index (no file read). The scratchpad has none, whatever is pasted there. */
  typeIdOf(file: TFile): string | null {
    if (isScratchpad(file.path)) return null;
    const id: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.[TYPE_PROPERTY];
    return typeof id === "string" ? id : null;
  }

  /** Whether the person has put this note away, from Obsidian's own index (no file read). */
  isArchived(file: TFile): boolean {
    return this.app.metadataCache.getFileCache(file)?.frontmatter?.[ARCHIVED_PROPERTY] === true;
  }

  /** A to Z: the one order, since the first type kept in a folder says what the folder is. */
  typesByName(): VaultType[] {
    return [...this.types.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Every type with its notes, A to Z, from Obsidian's own index (no file read). */
  collections(): TypeCollection[] {
    const byType = new Map([...this.types.keys()].map((id): [string, TFile[]] => [id, []]));
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (file.path.startsWith("_")) continue;
      byType.get(this.typeIdOf(file) ?? "")?.push(file);
    }
    return this.typesByName().map((type) => {
      const all = byType.get(type.id) ?? [];
      return {
        type,
        files: all.filter((f) => !this.isArchived(f)),
        archived: all.filter((f) => this.isArchived(f)),
      };
    });
  }

  /** Every note of a type with what it goes by, from Obsidian's own index (no file read). */
  linkable(): Linkable[] {
    return this.collections().flatMap(({ type, files, archived }) => {
      const first = type.view.collection.sections?.first?.field;
      return [...files, ...archived].map((file) => {
        const properties = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
        const { title, aliases, alias } = properties;
        return {
          file,
          type,
          titles: [...new Set([file.basename, ...namesIn(typeof title === "string" ? [title] : [])])],
          aliases: [...namesIn(aliases), ...namesIn(alias)],
          archived: this.isArchived(file),
          first: first !== undefined && getField(properties, first) === true,
        };
      });
    });
  }

  /** Folders whose ordinary notes are in none of Kibako's lists, and not for Kibako AI. */
  leftOut(): string[] {
    return [...this.hiddenFolders, ...this.templateFolders()];
  }

  /** Every note that is in no collection, except templates and the folders the person hides. */
  ordinaryNotes(): TFile[] {
    const out = this.leftOut();
    return this.app.vault
      .getMarkdownFiles()
      .filter((f) => !isLeftOut(f.path, out) && !this.types.has(this.typeIdOf(f) ?? ""));
  }

  /** The ordinary notes that are not a day of the journal; those the person has put away only when asked for. */
  otherNotes(archived = false): TFile[] {
    return this.ordinaryNotes().filter((f) => this.dateOf(f) === null && (archived || !this.isArchived(f)));
  }

  /** The daily notes, newest first. */
  days(): Day[] {
    return this.ordinaryNotes()
      .flatMap((file) => {
        const date = this.dateOf(file);
        return date === null ? [] : [{ file, date }];
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  /** The day a file is the daily note of. It may still be in a collection, or hidden. */
  dateOf(file: Pick<TFile, "path">): string | null {
    const daily = this.dailyNotes();
    if (!daily) return null;
    const of = JSON.stringify(daily);
    if (this.dates.of !== of) this.dates = { of, at: new Map() };
    const known = this.dates.at.get(file.path);
    if (known !== undefined) return known;
    const name = dayName(file.path, daily.folder);
    // Obsidian exports the function with the types of its module, which can't be called.
    const read = moment as unknown as (
      text: string,
      format: string,
      strict: boolean,
    ) => { isValid(): boolean; format(as: string): string };
    const day = name === null ? null : read(name, daily.format, true);
    const date = day?.isValid() ? day.format(DAY_FORMAT) : null;
    this.dates.at.set(file.path, date);
    return date;
  }

  /** The settings of Obsidian's own Daily notes, null when it is off. It does not publish them as an API. */
  dailyNotes(): DailyNotes | null {
    const plugin = (
      this.app as unknown as {
        internalPlugins?: {
          getPluginById?: (id: string) => {
            enabled?: boolean;
            instance?: { options?: { folder?: unknown; format?: unknown; template?: unknown } };
          } | null;
        };
      }
    ).internalPlugins?.getPluginById?.("daily-notes");
    if (!plugin?.enabled) return null;
    const { folder, format, template } = plugin.instance?.options ?? {};
    return {
      // Without one, today's note goes where Obsidian puts every new note.
      folder:
        typeof folder === "string" && folder.trim() !== ""
          ? folder
          : this.app.fileManager.getNewFileParent("").path,
      format: typeof format === "string" && format !== "" ? format : DAY_FORMAT,
      template: typeof template === "string" ? template.trim() : "",
    };
  }

  /** The first day of a week where the person is, as Obsidian has it: 0 is Sunday. */
  firstWeekday(): number {
    return (moment as unknown as { localeData(): { firstDayOfWeek(): number } })
      .localeData()
      .firstDayOfWeek();
  }

  /** Where the daily note of any day goes and what it starts with, as Obsidian makes today's. */
  async newDay(date: string): Promise<{ path: string; text: string } | null> {
    const daily = this.dailyNotes();
    if (!daily) return null;
    const { vault } = this.app;
    const at = moment as unknown as (text: string) => { format(as: string): string };
    // The day that was asked for, at the time it is now.
    const day = at(`${date}T${new Date().toTimeString().slice(0, 8)}`);
    const name = day.format(daily.format).trim();
    const from = daily.template && normalizePath(daily.template.replace(/(\.md)?$/i, ".md"));
    const template = from ? vault.getFileByPath(from) : null;
    if (from && !template) throw new Error(`the template of Daily notes, ${from}, isn’t there.`);
    return {
      path: normalizePath(`${daily.folder}/${name}.md`),
      text: template ? filledIn(await vault.cachedRead(template), name, (as) => day.format(as)) : "",
    };
  }

  /** What a day says, under its own headings. */
  async partsOf({ file }: Day): Promise<Part[]> {
    const { mtime } = file.stat;
    const cached = this.parts.get(file.path);
    if (cached?.mtime === mtime) return cached.parts;
    const parts = partsOf(await this.app.vault.cachedRead(file));
    this.parts.set(file.path, { mtime, parts });
    return parts;
  }

  /** The headings that come back from day to day, from Obsidian's own index (no file read). */
  headingsOf(days: readonly Day[]): string[] {
    return commonHeadings(
      days.map(({ file }) =>
        (this.app.metadataCache.getFileCache(file)?.headings ?? [])
          .filter((h) => h.level <= 2)
          .map((h) => headingWords(h.heading)),
      ),
    );
  }

  /** The line of the file, from 1, that a day's heading is on. */
  lineOfHeading(file: TFile, heading: string): number | undefined {
    const found = this.app.metadataCache
      .getFileCache(file)
      ?.headings?.find((h) => h.level <= 2 && sameHeading(h.heading, heading));
    return found && found.position.start.line + 1;
  }

  /** `archived`: with the ordinary notes the person has put away, for the pages that can show them. */
  listing(archived = false): Listing {
    return byCategory(this.collections(), this.otherNotes(archived));
  }

  /** The inbox as the vault writes it, also when nothing is in it; null without one, or when it is hidden. */
  inboxFolder(): string | null {
    const folder = this.app.vault.getRoot().children.find((f) => f instanceof TFolder && isInbox(f.name));
    if (!folder || !this.listsByFolder(`${folder.name}/`)) return null;
    return placeOfNote(`${folder.name}/`, this.typesByName()) ? null : folder.name;
  }

  /** The same, or the one that can be made; null when notes in it would be listed elsewhere, or nowhere. */
  inboxToWrite(): string | null {
    const folder = this.inboxFolder();
    if (folder !== null) return folder;
    const free = this.listsByFolder(`${INBOX}/`) && !placeOfNote(`${INBOX}/`, this.typesByName());
    return free ? INBOX : null;
  }

  /** The person's rough page, once they have opened it. */
  scratchpad(): TFile | null {
    const file = this.app.vault.getRoot().children.find((f) => f instanceof TFile && isScratchpad(f.path));
    return file instanceof TFile ? file : null;
  }

  /** Where this ordinary note is listed, said beside notes from other lists. */
  listNameOf(file: TFile): string {
    if (this.dateOf(file) !== null) return "Journal";
    const place = placeOfNote(file.path, this.typesByName());
    if (!place) return isInbox(topFolder(file.path) ?? "") ? "Inbox" : "Other notes";
    return "type" in place ? place.type.name : place.category;
  }

  /** The ordinary notes kept in this type's folder, archived ones too, what changed last first. */
  notesBeside(type: VaultType): TFile[] {
    const { alone, categories } = this.listing(true);
    const own = [...alone, ...categories.flatMap((c) => c.collections)].find((c) => c.type.id === type.id);
    return [...(own?.notes ?? [])].sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  /** A note that is listed by the folder it is in: not one of a collection, a day of the journal or a hidden one. */
  isListedByFolder(file: TFile): boolean {
    return this.isOrdinary(file) && this.listsByFolder(file.path);
  }

  /** Whether an ordinary note at this path, there or not, is listed by its folder. */
  listsByFolder(path: string): boolean {
    const hidden = isLeftOut(path, this.leftOut());
    return !hidden && this.dateOf({ path }) === null;
  }

  isOrdinary(file: TFile): boolean {
    return (
      file.extension === "md" &&
      !file.path.startsWith("_") &&
      !isScratchpad(file.path) &&
      !this.types.has(this.typeIdOf(file) ?? "")
    );
  }

  /** The files that link to this one, from Obsidian's own index (no file read). */
  private linkingTo(target: TFile): TFile[] {
    const out = this.leftOut();
    return Object.entries(this.app.metadataCache.resolvedLinks)
      .filter(([source, links]) => links[target.path] && source !== target.path)
      .map(([source]) => this.app.vault.getAbstractFileByPath(source))
      .filter((f): f is TFile => f instanceof TFile && f.extension === "md")
      .filter((f) => !isLeftOut(f.path, this.types.has(this.typeIdOf(f) ?? "") ? [] : out));
  }

  /** The date of a day of the journal; null for every other note, and for a day that is in a collection. */
  private dayOf(file: TFile): string | null {
    return this.isOrdinary(file) ? this.dateOf(file) : null;
  }

  /** The days of the journal that link to this note, newest first, and the first `shown` of them read. */
  async daysLinkingTo(target: TFile, shown: number): Promise<Some<LinkedDay>> {
    const days = this.linkingTo(target)
      .flatMap((file) => {
        const date = this.dayOf(file);
        return date === null ? [] : [{ file, date }];
      })
      .sort((a, b) => b.date.localeCompare(a.date));
    const items = await Promise.all(
      days.slice(0, shown).map(async (day) => ({ day, words: await this.wordsAbout(target, day.file) })),
    );
    return { total: days.length, items };
  }

  /** The other notes that link to this one, what changed last first, and the first `shown` of them read. */
  async linkedTo(target: TFile, shown: number): Promise<Some<LinkedNote>> {
    const files = this.linkingTo(target)
      .filter((f) => this.dayOf(f) === null)
      .sort(
        (a, b) => b.stat.mtime - a.stat.mtime || a.path.localeCompare(b.path, undefined, { numeric: true }),
      );
    const items = await Promise.all(
      files.slice(0, shown).map(async (file) => ({
        file,
        note: (await this.readAll([file]))[0] ?? null,
        words: await this.wordsAbout(target, file),
      })),
    );
    return { total: files.length, items };
  }

  /** What `file` says where it links to `target`: its words, or else the name of the property. */
  private async wordsAbout(target: TFile, file: TFile): Promise<string> {
    const cache = this.app.metadataCache.getFileCache(file);
    const here = ({ link }: { link: string }) => this.linked(link, file.path)?.path === target.path;
    const links = [...(cache?.links ?? []), ...(cache?.embeds ?? [])].filter(here);
    if (links.length > 0) {
      const lines = (await this.app.vault.cachedRead(file)).split(/\r?\n/);
      for (const { original, position } of links) {
        const words = wordsAround(lines[position.start.line] ?? "", original);
        if (words) return words;
      }
    }
    // A link in a list is under "people.0".
    const key = cache?.frontmatterLinks?.find(here)?.key.split(".")[0];
    if (!key) return "";
    const type = this.types.get(this.typeIdOf(file) ?? "");
    return type?.fields.find((f) => f.key === key)?.label ?? labelOf(key);
  }

  private linked(link: string, from: string): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(link.split("#")[0] ?? link, from);
  }

  /** Where Obsidian's own Templates and the Templater plugin keep theirs. Neither publishes it as an API. */
  private templateFolders(): string[] {
    const app = this.app as unknown as {
      internalPlugins?: {
        getPluginById?: (id: string) => { instance?: { options?: { folder?: unknown } } } | null;
      };
      plugins?: { plugins?: Record<string, { settings?: { templates_folder?: unknown } } | undefined> };
    };
    return [
      app.internalPlugins?.getPluginById?.("templates")?.instance?.options?.folder,
      app.plugins?.plugins?.["templater-obsidian"]?.settings?.templates_folder,
    ].filter((folder): folder is string => typeof folder === "string");
  }

  /** The first words of an ordinary note, or why it is not in the collection it names. */
  async lineOf(file: TFile): Promise<string> {
    const id = this.typeIdOf(file);
    if (id !== null)
      return this.broken.has(id) ? `_types/${id}.md needs a fix` : `There is no type called “${id}”`;
    const { mtime } = file.stat;
    const cached = this.lines.get(file.path);
    if (cached?.mtime === mtime) return cached.line;
    const line = firstLine(await this.app.vault.cachedRead(file)).slice(0, 300);
    this.lines.set(file.path, { mtime, line });
    return line;
  }

  /** More of it than its first line, for telling one note from another without opening it. */
  async openingOf(file: TFile): Promise<string> {
    if (this.typeIdOf(file) !== null) return this.lineOf(file);
    const { mtime } = file.stat;
    const cached = this.openings.get(file.path);
    if (cached?.mtime === mtime) return cached.words;
    const { lines, bodyStart } = splitNote(await this.app.vault.cachedRead(file));
    const words = firstWords(lines.slice(bodyStart).join("\n")).replaceAll("\n", " · ").slice(0, 300);
    this.openings.set(file.path, { mtime, words });
    return words;
  }

  /** Name the note's type in its properties; its words stay as they are. */
  turnInto(file: TFile, type: VaultType): Promise<EditResult> {
    return this.edit(file.path, (text) => setNoteType(text, type.id));
  }

  setArchived(path: string, archived: boolean): Promise<EditResult> {
    return this.edit(path, (text) => setArchived(text, archived));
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

  /** A file came, went or moved. One that is no note may be a photo, which any note can show. */
  forget(path: string): void {
    if (!path.endsWith(".md")) this.cache.clear();
    this.cache.delete(path);
    this.lines.delete(path);
    this.openings.delete(path);
    this.parts.delete(path);
    this.dates.at.delete(path);
  }

  async read(file: TFile): Promise<LoadedNote | Unreadable | null> {
    if (isScratchpad(file.path)) return null;
    const cached = this.cache.get(file.path);
    if (cached?.mtime === file.stat.mtime) return cached.note;
    const { mtime } = file.stat;
    const text = await this.app.vault.cachedRead(file);
    const note = this.parse(file, text);
    if (note?.type) this.cache.set(file.path, { mtime, note });
    return note;
  }

  private parse(file: TFile, text: string): LoadedNote | Unreadable | null {
    const id = noteTypeOf(text);
    if (id === null) return null;
    const type = this.types.get(id);
    if (!type) return { type: null, typeId: id, problems: this.broken.get(id) ?? [] };
    const parsed = parseNote(type, text, {
      fileName: file.basename,
      resolveImage: (target) => this.image(target, file.path),
    });
    return {
      ...parsed,
      type,
      record: {
        id: file.path,
        type: id,
        title: parsed.title,
        data: parsed.data,
      },
    };
  }

  /** What the person wrote in one section of a page, and with it the whole note as it is now. */
  async write(
    record: ViewRecord,
    fieldRef: string,
    was: string,
    words: string,
  ): Promise<Written & { note?: LoadedNote }> {
    const type = this.types.get(record.type);
    const file = this.app.vault.getFileByPath(record.id);
    if (!type || !file) return { ok: false, message: "That note is not there any more." };
    const written: WriteResult[] = [];
    const saved = await this.edit(record.id, (text) => {
      const result = setSection(type, text, fieldRef.slice("data.".length), was, words);
      written.push(result);
      return result;
    });
    const result = written.at(-1);
    if (result && !result.ok) {
      const { message, now } = result;
      return { ok: false, message, ...(now ? { now: { ...now, field: `data.${now.field}` } } : {}) };
    }
    if (!saved.ok) return { ok: false, message: saved.message };
    if (!result) return { ok: false, message: "Nothing changed." };
    const note = this.parse(file, result.text);
    return { ok: true, field: `data.${result.field}`, words: result.words, ...(note?.type ? { note } : {}) };
  }

  /** A picture the person gives a note, kept where Obsidian keeps what belongs to it. */
  async attach(
    record: ViewRecord,
    given: File,
  ): Promise<{ ok: true; link: string } | { ok: false; message: string }> {
    // One that is pasted has no name of its own.
    const [, base = "", end = ""] = /^(.*?)(\.\w+)?$/.exec(given.name) ?? [];
    const kind = given.type.replace(/^image\/|\+.*$/g, "").replace("jpeg", "jpg");
    const name = !base || base === "image" ? (record.title ?? "picture") : base;
    try {
      const path = await this.app.fileManager.getAvailablePathForAttachment(
        `${fileNameOf(name) || "picture"}${end || `.${kind || "png"}`}`,
        record.id,
      );
      const file = await this.app.vault.createBinary(path, await given.arrayBuffer());
      const link = this.app.metadataCache.fileToLinktext(file, record.id);
      return { ok: true, link: `[[${link}]]` };
    } catch {
      return { ok: false, message: "The picture could not be saved." };
    }
  }

  /**
   * Another title for a note: its file is renamed, and links follow. Letters a file's name can't have are kept
   * in a `title` property, which a note that has one keeps.
   */
  async rename(record: ViewRecord, title: string): Promise<EditResult | { ok: true }> {
    const file = this.app.vault.getFileByPath(record.id);
    if (!file) return { ok: false, message: "That note is not there any more." };
    const name = fileNameOf(title);
    if (name === "") return { ok: false, message: "A title needs a letter or a number." };
    const text = await this.app.vault.read(file);
    const property = readProperties(splitNote(text).yaml)?.title;
    const titled = property !== undefined && property !== null && property !== "";
    // A file the person named otherwise keeps its name.
    const follows = !titled || fileNameOf(String(property)) === file.basename;
    const folder = file.path.slice(0, file.path.length - file.name.length);
    const to = follows ? `${folder}${name}.md` : file.path;
    const there = this.app.vault.getAbstractFileByPath(to);
    if (there && there !== file)
      return { ok: false, message: `There is already a “${name}” here. Rename one of them first.` };
    if (titled || name !== title) {
      const saved = await this.edit(record.id, (now) => setTitle(now, title));
      if (!saved.ok) return saved;
    }
    if (to === file.path) return { ok: true };
    try {
      await this.app.fileManager.renameFile(file, to);
      return { ok: true };
    } catch {
      return { ok: false, message: `“${file.basename}” could not be renamed.` };
    }
  }

  private image(target: string, from: string): { src: string } | null {
    if (/^https?:\/\//i.test(target)) return { src: target };
    const file = this.linked(target, from);
    return file ? { src: this.app.vault.getResourcePath(file) } : null;
  }

  /** Apply a one-line edit to the note as it is on disk now; nothing is written when it is refused. */
  private async edit(path: string, change: (text: string) => EditResult): Promise<EditResult> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return { ok: false, message: "That note is not there any more." };
    let result: EditResult = { ok: false, message: "Nothing changed." };
    try {
      await this.app.vault.process(file, (text) => {
        result = change(text);
        return result.ok ? result.text : text;
      });
    } catch {
      return { ok: false, message: `“${file.basename}” could not be saved.` };
    }
    return result;
  }

  /**
   * The views' writes: one property, or one task of a list. A task with `done` is ticked or unticked; one with
   * only a date gets that date (null takes it away), and without `index` is a new one. A `day` is one of a log,
   * put there or taken back.
   */
  async patch(record: ViewRecord, fieldRef: string, value: unknown, index?: number): Promise<EditResult> {
    const key = fieldRef.slice("data.".length);
    const type = this.types.get(record.type);
    const { what, done, due, day } = (value ?? {}) as Partial<
      Record<"what" | "done" | "due" | "day", unknown>
    >;
    if (type && typeof day === "string" && typeof done === "boolean")
      return this.edit(record.id, (text) => setLogDay(type, text, key, day, done));
    if (type && typeof what === "string") {
      if (typeof done === "boolean" && index !== undefined)
        return this.edit(record.id, (text) => setTaskDone(type, text, key, index, what, done));
      if (done === undefined && (due === null || typeof due === "string"))
        return this.edit(record.id, (text) => setTaskDue(type, text, key, what, due, index));
    } else if (type && index === undefined)
      return this.edit(record.id, (text) => setProperty(type, text, key, value));
    return { ok: false, message: "That can only be changed in the note itself." };
  }
}
