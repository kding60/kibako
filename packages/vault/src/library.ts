// The vault as an assistant's server sees it: typed notes, read and searched by type, and written
// through the same checks as everything else. Storage comes in through `VaultFiles` (a folder, a GitHub
// repository). Notes without a type are never listed, returned or changed, unless the person lets this
// assistant have them (`allNotes`).
import { judge, loadsMore, ownKeys, pictureKeys } from "./access.ts";
import { folderKey, INBOX, isLeftOut } from "./folders.ts";
import { imageFinder } from "./images.ts";
import { noteTypeOf, parseNote, type VaultNote } from "./note.ts";
import {
  changedLines,
  isNotePath,
  parseSuggestion,
  SUGGESTIONS_FOLDER,
  type Suggestion,
  suggestionPath,
  suggestionText,
  versionOf,
} from "./suggestions.ts";
import { firstParagraph, type Problem, splice, splitNote } from "./text.ts";
import { parseTypeFile, typeIdAt, type VaultType } from "./type-file.ts";
import { isArchived } from "./view/index.ts";
import { readProperties } from "./yaml.ts";

export interface VaultSnapshot {
  /** Markdown files outside hidden folders, by vault path. */
  notes: ReadonlyMap<string, string>;
  /** Paths of every other file, for checking that an image exists. */
  others: readonly string[];
}

export interface VaultFiles {
  read(): Promise<VaultSnapshot>;
  /** Add a file, or replace one that still holds `previous`. Throws `StaleFileError` when it does not. */
  write(file: { path: string; text: string; previous: string | null; message: string }): Promise<void>;
}

export class StaleFileError extends Error {}

export type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };
const no = (message: string): { ok: false; message: string } => ({ ok: false, message });

interface Entry {
  path: string;
  text: string;
  /** Null for a note without one. */
  type: VaultType | null;
  note: Pick<VaultNote, "title" | "data" | "problems">;
}

export interface NoteSummary {
  path: string;
  type: string | null;
  title: string;
  /** The first line that matched, when the match was not in the title. */
  line?: string;
  /** The person has put it away. */
  archived?: true;
}

export type Saved =
  | { status: "saved"; path: string }
  /** What was there is not all there any more. */
  | { status: "changed"; path: string }
  | { status: "suggested"; path: string; because: string };

export interface PinnedNote {
  path: string;
  title: string;
  details: string;
}

const MAX_NOTE = 100_000;
const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const baseName = (path: string) => path.split("/").at(-1) ?? path;
const fileTitle = (path: string) => baseName(path).replace(/\.md$/, "");

/** Pinned text goes into every conversation, so it is kept short. */
const MAX_PINNED = 50;
const MAX_PINNED_DETAILS = 300;

export interface LibraryOptions {
  now?: () => Date;
  /** What loads something from the web is not added without the person seeing it first. */
  askAboutWeb?: boolean;
  /** Notes without a type too, except those in these folders. Only for an assistant the person lets have them. */
  allNotes?: { leaveOut: readonly string[] };
  /**
   * Changes to what is there are made at once. Only for an assistant the person lets do that. Deletions, changes that
   * load something from the web and what every assistant is told still wait.
   */
  direct?: boolean;
}

function ordinary(path: string, text: string): Entry {
  const { title, archived } = readProperties(splitNote(text).yaml) ?? {};
  return {
    path,
    text,
    type: null,
    note: {
      title: typeof title === "string" && title.trim() !== "" ? title.trim() : fileTitle(path),
      data: { archived: archived === true },
      problems: [],
    },
  };
}

export class VaultLibrary {
  private files: VaultFiles;
  private options: LibraryOptions;
  /** What was read last, by path: a server is asked again and again about notes that rarely change. */
  private kept = new Map<string, Entry>();
  private readTypes = new Map<string, { text: string; type: VaultType }>();
  private images = { of: [] as readonly string[], find: imageFinder([]) };

  constructor(files: VaultFiles, options: LibraryOptions = {}) {
    this.files = files;
    this.options = options;
  }

  /** Whether notes without a type are here too. */
  get hasAllNotes(): boolean {
    return this.options.allNotes !== undefined;
  }

  /** Whether it changes what is there without asking. */
  get isDirect(): boolean {
    return this.options.direct === true;
  }

  private async load() {
    const { notes, others } = await this.files.read();
    const types = new Map<string, VaultType>();
    const guides = new Map<string, string>();
    for (const [path, text] of notes) {
      const id = typeIdAt(path);
      if (id === null) continue;
      const known = this.readTypes.get(id);
      const type = known?.text === text ? known.type : parseTypeFile(id, text).type;
      if (!type) continue;
      this.readTypes.set(id, { text, type });
      types.set(id, type);
      guides.set(id, text);
    }
    const { of } = this.images;
    if (of.length !== others.length || others.some((p, i) => p !== of[i])) {
      this.images = { of: others, find: imageFinder(others) };
      this.kept.clear();
    }
    const { find } = this.images;
    const parse = (type: VaultType, path: string, text: string) =>
      parseNote(type, text, {
        fileName: fileTitle(path),
        // Only whether it is there matters here: nothing is drawn.
        resolveImage: (target) =>
          /^https?:\/\//i.test(target) || find(target, path).length > 0 ? { src: target } : null,
      });
    const { allNotes } = this.options;
    const entries: Entry[] = [];
    for (const [path, text] of notes) {
      if (!isNotePath(path)) continue;
      const type = types.get(noteTypeOf(text) ?? "") ?? null;
      if (!type && (!allNotes || isLeftOut(path, allNotes.leaveOut))) continue;
      const known = this.kept.get(path);
      if (known?.text === text && known.type === type) entries.push(known);
      else entries.push(type ? { path, text, type, note: parse(type, path, text) } : ordinary(path, text));
    }
    this.kept = new Map(entries.map((e) => [e.path, e]));
    /** Of a note without a type those of every type: it may be given one later. */
    const keysOf = (type: VaultType | null) => {
      const all = type ? [type] : [...types.values()];
      return { own: all.flatMap(ownKeys), pictures: all.flatMap(pictureKeys) };
    };
    return { notes, others, types, guides, entries, keysOf, parse };
  }

  async types(): Promise<{ id: string; name: string; notes: number; archived: number; about: string }[]> {
    const { types, guides, entries } = await this.load();
    return [...types.values()].map((t) => {
      const all = entries.filter((e) => e.type === t);
      const archived = all.filter((e) => isArchived(e.note)).length;
      const about = firstParagraph(guides.get(t.id) ?? "");
      return { id: t.id, name: t.name, notes: all.length - archived, archived, about };
    });
  }

  /** The type file itself: it already says when to save one, how to write it and which fields it has. */
  async guide(id: string): Promise<Outcome<string>> {
    const { guides } = await this.load();
    const text = guides.get(id);
    return text === undefined
      ? no(`There is no type "${id}". Types: ${[...guides.keys()].join(", ") || "none yet"}.`)
      : { ok: true, value: text };
  }

  async search(query: string, typeId?: string, limit = 20): Promise<{ total: number; notes: NoteSummary[] }> {
    const { entries } = await this.load();
    const words = fold(query).split(/\s+/).filter(Boolean);
    const found = entries.flatMap((e) => {
      if (typeId !== undefined && e.type?.id !== typeId) return [];
      // A person knows a note without a type by its file and its folder.
      const title = fold(e.type ? e.note.title : `${e.note.title} ${e.path}`);
      const text = fold(e.text);
      if (!words.every((w) => title.includes(w) || text.includes(w))) return [];
      const inTitle = words.every((w) => title.includes(w));
      const line = inTitle
        ? undefined
        : e.text.split(/\r?\n/).find((l) => words.some((w) => fold(l).includes(w) && !title.includes(w)));
      return [
        {
          inTitle,
          archived: isArchived(e.note),
          path: e.path,
          type: e.type?.id ?? null,
          title: e.note.title,
          line: line?.trim().slice(0, 200),
        },
      ];
    });
    found.sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        Number(b.inTitle) - Number(a.inTitle) ||
        a.title.localeCompare(b.title),
    );
    return {
      total: found.length,
      notes: found.slice(0, limit).map(({ path, type, title, line, archived }) => ({
        path,
        type,
        title,
        ...(line ? { line } : {}),
        ...(archived ? { archived } : {}),
      })),
    };
  }

  async read(
    path: string,
  ): Promise<Outcome<{ path: string; text: string; problems: Problem[]; waiting: number }>> {
    const { entries, notes } = await this.load();
    const entry = entries.find((e) => e.path === path);
    if (!entry) return no(`There is no note at "${path}". Use search_notes to find its path.`);
    const waiting = suggestionsIn(notes).filter((s) => s.suggestion.note === path).length;
    return { ok: true, value: { path, text: entry.text, problems: entry.note.problems, waiting } };
  }

  /** What the person ticked for every assistant to know. */
  async pinned(): Promise<PinnedNote[]> {
    const { entries } = await this.load();
    return entries
      .filter((e) => !isArchived(e.note) && e.type?.fields.some((f) => f.pin && e.note.data[f.key] === true))
      .slice(0, MAX_PINNED)
      .map((e) => {
        const text = e.type?.sections.find(
          (s) => s.type === "text" && typeof e.note.data[s.key] === "string",
        );
        const details = text ? String(e.note.data[text.key]).replace(/\s+/g, " ").trim() : "";
        return { path: e.path, title: e.note.title, details: details.slice(0, MAX_PINNED_DETAILS) };
      });
  }

  /** Where a note without a type goes: a folder that is there, by the name it has, or the inbox. */
  private folderFor({ notes, others }: VaultSnapshot, folder = ""): Outcome<string> {
    const wanted = folderKey(folder) || INBOX;
    const deep = wanted.split("/").length;
    const above = (path: string) => path.split("/").slice(0, -1).slice(0, deep).join("/");
    const at = [...notes.keys(), ...others].find((path) => folderKey(above(path)) === wanted);
    if (at === undefined && wanted !== INBOX)
      return no(
        `There is no folder "${folder}" with anything in it. Use another, or leave it out for the inbox.`,
      );
    const found = at === undefined ? INBOX : above(at);
    return isLeftOut(`${found}/`, this.options.allNotes?.leaveOut ?? [])
      ? no(`The user keeps "${found}" to themselves. Choose another folder.`)
      : { ok: true, value: found };
  }

  async create(input: {
    /** Without one it is an ordinary note, which goes in `folder`. */
    type?: string;
    folder?: string;
    name: string;
    text: string;
    from: string;
    allowDuplicate?: boolean;
  }): Promise<Outcome<Saved>> {
    const { types, entries, notes, others, keysOf, parse } = await this.load();
    const type = types.get(input.type ?? "") ?? null;
    if (!type && (input.type !== undefined || !this.hasAllNotes))
      return no(`There is no type "${input.type}". Types: ${[...types.keys()].join(", ") || "none yet"}.`);
    if (type && input.folder !== undefined)
      return no(`Leave out the folder: notes of type "${type.id}" go in ${type.folder}.`);
    const folder = type
      ? { ok: true as const, value: type.folder }
      : this.folderFor({ notes, others }, input.folder);
    if (!folder.ok) return folder;
    const name = input.name.trim().replace(/\.md$/i, "");
    // The characters Obsidian and file systems refuse in a name.
    if (name === "" || name.length > 120 || /[\\/:*?"<>|#^[\]\p{Cc}]/u.test(name) || /^[._]/.test(name))
      return no(`Choose another name: 1 to 120 characters, without \\ / : * ? " < > | # ^ [ ].`);
    if (input.text.length > MAX_NOTE) return no("The note is too long.");
    const path = `${folder.value}/${name}.md`;
    if (!isNotePath(path)) return no(`Notes can't be saved in ${folder.value}.`);
    const taken = [...notes.keys()].find((p) => p.toLowerCase() === path.toLowerCase());
    if (taken) return no(`There is already a note at "${taken}". Read it and change it instead.`);

    const text = input.text.endsWith("\n") ? input.text : `${input.text}\n`;
    const { own, pictures } = keysOf(type);
    const verdict = judge(type, null, text, own);
    if (verdict.kind === "refuse") return no(verdict.message);
    if (this.options.askAboutWeb && loadsMore(pictures, null, text))
      return no(
        "Not saved. Leave out what loads from the web, such as a picture, and add it with change_note afterwards: the user approves that.",
      );
    const note = type ? parse(type, path, text) : ordinary(path, text).note;
    const wrong = errorsIn(note);
    if (wrong.length > 0) return no(`Not saved. Fix this and try again:\n${wrong.join("\n")}`);
    const same = entries.find((e) => e.type === type && fold(e.note.title) === fold(note.title));
    if (same && !input.allowDuplicate)
      return no(
        isArchived(same.note)
          ? `"${same.path}" has the same title, but the user has archived it. Ask whether to add to that one, or pass allow_duplicate for a new one.`
          : `"${same.path}" has the same title. Change that note instead, or pass allow_duplicate if this really is another one.`,
      );
    return this.store(
      { path, text, previous: null, message: `Add ${path} (${input.from})` },
      { status: "saved", path },
    );
  }

  async change(input: {
    path: string;
    oldText: string;
    newText: string;
    from: string;
    why?: string;
    /** The person wants to see it first, whatever it is. */
    wait?: boolean;
  }): Promise<Outcome<Saved>> {
    const { entries, notes, keysOf, parse } = await this.load();
    const entry = entries.find((e) => e.path === input.path);
    if (!entry) return no(`There is no note at "${input.path}". Use search_notes to find its path.`);
    const { text, type } = entry;
    const now = text.replaceAll("\r\n", "\n");
    const old = input.oldText.replaceAll("\r\n", "\n");
    const isEmpty = old === "" && now.trim() === "";
    const pieces = isEmpty ? 1 : old === "" ? 0 : now.split(old).length - 1;
    if (pieces !== 1)
      return no(
        pieces === 0
          ? "old_text is not in the note. Read the note again and copy it exactly."
          : `old_text is in the note ${pieces} times. Include more of the lines around it.`,
      );
    const at = now.indexOf(old);
    const given = input.newText.replaceAll("\r\n", "\n");
    const words = isEmpty && !given.endsWith("\n") ? `${given}\n` : given;
    const next = now.slice(0, at) + words + now.slice(at + old.length);
    if (next === now) return no("Nothing would change.");
    if (next.length > MAX_NOTE) return no("The note would be too long.");
    const { own, pictures } = keysOf(type);
    const judged = judge(type, now, next, own, this.isDirect);
    if (judged.kind === "refuse") return no(judged.message);
    const isChange = judged.kind === "apply" && judged.changes === true;
    const because =
      judged.kind === "suggest"
        ? judged.because
        : (this.options.askAboutWeb || isChange) && loadsMore(pictures, now, next)
          ? "it loads something from the web"
          : input.wait
            ? "the user wants to approve it first"
            : null;
    const known = new Set(entry.note.problems.map((p) => p.message));
    const wrong = type ? errorsIn(parse(type, input.path, next), known) : [];
    if (wrong.length > 0) return no(`Not saved. Fix this and try again:\n${wrong.join("\n")}`);
    // A suggestion is found again by the lines it is about, and here there are none.
    if (because !== null && isEmpty)
      return no(
        `Not saved: ${because}, and a change to an empty note can't wait. Show the user what you would write.`,
      );
    if (because !== null)
      return this.suggest(notes, { note: input.path, change: changedLines(now, next) }, input, because);
    return this.store(
      {
        path: input.path,
        text: splice(text, at, old.length, words),
        previous: text,
        message: `${isChange ? "Change" : "Add to"} ${input.path} (${input.from})`,
      },
      { status: isChange ? "changed" : "saved", path: input.path },
    );
  }

  /** Deleting is always the person's to approve. */
  async remove(input: { path: string; from: string; why?: string }): Promise<Outcome<Saved>> {
    const { entries, notes } = await this.load();
    const entry = entries.find((e) => e.path === input.path);
    if (!entry) return no(`There is no note at "${input.path}". Use search_notes to find its path.`);
    const what = { note: input.path, version: versionOf(entry.text) };
    return this.suggest(notes, what, input, "it deletes a note");
  }

  private async suggest(
    notes: ReadonlyMap<string, string>,
    what: Pick<Suggestion, "note" | "change" | "version">,
    by: { from: string; why?: string },
    because: string,
  ): Promise<Outcome<Saved>> {
    const waiting = suggestionsIn(notes);
    if (waiting.length >= 200)
      return no("200 suggestions are waiting. Ask the user to go through them first.");
    const twin = waiting.find(
      ({ suggestion: s }) =>
        s.note === what.note &&
        s.version === what.version &&
        s.change?.before === what.change?.before &&
        s.change?.after === what.change?.after,
    );
    if (twin) return { ok: true, value: { status: "suggested", path: twin.path, because } };
    const suggestion: Suggestion = {
      ...what,
      from: by.from,
      made: (this.options.now?.() ?? new Date()).toISOString(),
      ...(by.why ? { why: by.why.slice(0, 300) } : {}),
    };
    const path = suggestionPath(suggestion, (p) => notes.has(p));
    return this.store(
      {
        path,
        text: suggestionText(suggestion),
        previous: null,
        message: `Suggest a change to ${what.note} (${by.from})`,
      },
      { status: "suggested", path, because },
    );
  }

  private async store(file: Parameters<VaultFiles["write"]>[0], saved: Saved): Promise<Outcome<Saved>> {
    try {
      await this.files.write(file);
      return { ok: true, value: saved };
    } catch (error) {
      if (error instanceof StaleFileError) return no("The note changed just now. Read it again and retry.");
      throw error;
    }
  }
}

export function suggestionsIn(
  notes: ReadonlyMap<string, string>,
): { path: string; suggestion: Suggestion }[] {
  return [...notes].flatMap(([path, text]) => {
    const suggestion = path.startsWith(`${SUGGESTIONS_FOLDER}/`) ? parseSuggestion(text) : null;
    return suggestion ? [{ path, suggestion }] : [];
  });
}

function errorsIn(note: Pick<VaultNote, "problems">, known: ReadonlySet<string> = new Set()): string[] {
  return note.problems
    .filter((p) => p.severity === "error" && !known.has(p.message))
    .map((p) => `Line ${p.line}: ${p.message}`);
}
