import {
  type App,
  type Editor,
  type EditorPosition,
  EditorSuggest,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  type TFile,
} from "obsidian";
import { endsInProse, isName, type Match, matching, nameAt } from "./at-names.ts";
import type { Linkable, Store } from "./store.ts";

type Choice = Match<Linkable> | { make: string };

const SHOWN = 8;

/** Type @ and a name in any note, and choose who or what it is: it becomes an ordinary link. */
export class LinkSuggest extends EditorSuggest<Choice> {
  /** Read once for each @, not at every key. */
  private notes: { of: string; all: Linkable[] } = { of: "", all: [] };
  private offered: Choice[] = [];

  constructor(
    app: App,
    private store: Store,
    private on: () => boolean,
    /** Asks what this is and makes a note of it; `then` is not called when the person changes their mind. */
    private make: (name: string, then: (file: TFile) => void) => void,
  ) {
    super(app);
    this.limit = SHOWN + 1;
  }

  override onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile | null,
  ): EditorSuggestTriggerInfo | null {
    const found = nameAt(editor.getLine(cursor.line).slice(0, cursor.ch));
    if (!found || !file || !this.on() || !this.store.ready) return null;
    if (!endsInProse(editor.getRange({ line: 0, ch: 0 }, cursor))) return null;
    const { at, query } = found;
    this.offered = this.choices(query, file, `${file.path}:${cursor.line}:${at}`);
    // With nothing to offer the line is left to the suggestions of other plugins.
    if (this.offered.length === 0) return null;
    return { start: { line: cursor.line, ch: at }, end: cursor, query };
  }

  override getSuggestions(): Choice[] {
    return this.offered;
  }

  /** `of` is where the @ stands. */
  private choices(query: string, file: TFile, of: string): Choice[] {
    if (query === "" || this.notes.of !== of) this.notes = { of, all: this.store.linkable() };
    const { all } = this.notes;
    const found: Choice[] = matching(
      all.filter((note) => note.file !== file),
      query,
      SHOWN,
    );
    const there = all.some((n) => [...n.titles, ...n.aliases].includes(query));
    return isName(query) && !there && this.store.types.size > 0 ? [...found, { make: query }] : found;
  }

  override renderSuggestion(choice: Choice, el: HTMLElement): void {
    el.addClass("mod-complex");
    const content = el.createDiv("suggestion-content");
    if ("make" in choice) {
      content.createDiv({ cls: "suggestion-title", text: `New note “${choice.make}”…` });
      return;
    }
    const { note, name } = choice;
    content.createDiv({ cls: "suggestion-title", text: name });
    if (name !== note.file.basename) content.createDiv({ cls: "suggestion-note", text: note.file.basename });
    const where = note.archived ? `${note.type.name}, archived` : note.type.name;
    el.createDiv("suggestion-aux").createSpan({ cls: "suggestion-flair", text: where });
  }

  override selectSuggestion(choice: Choice): void {
    const { context } = this;
    this.close();
    if (!context) return;
    const typed = context.editor.getRange(context.start, context.end);
    if ("make" in choice) this.make(choice.make, (file) => this.link(file, choice.make, context, typed));
    else this.link(choice.note.file, choice.name, context, typed);
  }

  private link(to: TFile, name: string, at: EditorSuggestContext, typed: string): void {
    const { editor, file, start, end } = at;
    // Something else may have been written there while the note was made.
    if (editor.getRange(start, end) !== typed) return;
    // Obsidian leaves the name out when the link says it already, and not when the link is a path.
    const link = this.app.fileManager.generateMarkdownLink(to, file.path, undefined, name);
    // A bar would end the cell of a table.
    const row = /^[\s>]*\|/.test(editor.getLine(start.line));
    const written = row ? link.replace(/(?<!\\)\|/g, "\\|") : link;
    // As Obsidian's own links do, so that undo brings back what was typed and no less.
    editor.replaceRange(written, start, end, "input.autocomplete");
    editor.setCursor({ line: start.line, ch: start.ch + written.length });
    editor.focus();
  }
}
