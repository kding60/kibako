// The editor that stands in for one section of a page: its markdown, drawn close to how the page reads. The
// marks around words show only where the person is. Obsidian brings CodeMirror; its own editor can't be put here.
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
  completionStatus,
} from "@codemirror/autocomplete";
import {
  cursorLineEnd,
  defaultKeymap,
  deleteToLineEnd,
  deleteToLineStart,
  history,
  historyKeymap,
  selectLineEnd,
} from "@codemirror/commands";
import { EditorSelection, EditorState, type Line, Prec, type Range, RangeSet } from "@codemirror/state";
import {
  BlockWrapper,
  type Command,
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { fenceTracker } from "@core/vault";
import { blocksIn, codeColours, codeOf, type Prism } from "./code-colours.ts";
import { type DrawMarkdown, type DrawnPieces, drawnPieces, placeOn } from "./drawn.ts";

/** What a line of a list starts with: its indent, its bullet or number, and its box. */
const MARK = /^(\s*)([-*+]|\d+[.)])[ \t]+(?:\[(.)\](?:[ \t]+|$))?|^(\s*)([-*+]|\d+[.)])$/;
const DATE = /^\d{4}-\d\d-\d\d(?:[ \t]*[:–—-][ \t]*)?/;
const HEADING = /^(#{1,6})[ \t]+/;
const QUOTE = /^>[ \t]?/;
/** The first or the last line of a block of code, when there is nothing else on it. */
const FENCE_ALONE = /^[\s>]*(?:`{3,}|~{3,})/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
/** Right under words, these dashes make a heading of them. */
const UNDER = /^ {0,3}-+[ \t]*$/;
/** A line with nothing on it that dashes could make a heading of. */
const NO_WORDS = /^\s*(?:$|#{1,6}[ \t]|>|\||(?:[-*+]|\d+[.)])[ \t])/;

/** Marks around words, and what is drawn between them. */
const INLINE: [pattern: RegExp, style: string][] = [
  [/(`+)([^`]+)(\1)/g, "kibako-w-code"],
  [/(\*\*|__)(?=\S)(.+?)(?<=\S)(\1)/g, "kibako-w-strong"],
  [/(?<![\p{L}\p{N}*])(\*)(?=[^\s*])([^*]*?[^\s*])(\*)(?![\p{L}\p{N}*])/gu, "kibako-w-em"],
  [/(?<![\p{L}\p{N}_])(_)(?=[^\s_])([^_]*?[^\s_])(_)(?![\p{L}\p{N}_])/gu, "kibako-w-em"],
  [/(~~)(?=\S)(.+?)(?<=\S)(~~)/g, "kibako-w-gone"],
  [/(==)(?=\S)(.+?)(?<=\S)(==)/g, "kibako-w-lit"],
  [/(!?\[\[(?:[^\]|]*\|)?)([^\]|]+)(\]\])/g, "kibako-w-link"],
  [/(!?\[)([^\][]+)(\]\([^)]*\))/g, "kibako-w-link"],
];

class Mark extends WidgetType {
  constructor(
    readonly kind: "bullet" | "number" | "box" | "ticked",
    readonly words: string,
  ) {
    super();
  }

  override eq(other: Mark): boolean {
    return other.kind === this.kind && other.words === this.words;
  }

  override toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement("span");
    el.className = `kibako-w-mark kibako-w-${this.kind}`;
    el.textContent = this.words;
    el.setAttribute("aria-hidden", "true");
    if (this.kind === "box" || this.kind === "ticked")
      el.addEventListener("mousedown", (event) => {
        event.preventDefault();
        const line = view.state.doc.lineAt(view.posAtDOM(el));
        const at = line.text.search(/\[.\]/);
        const insert = this.kind === "box" ? "x" : " ";
        if (at >= 0) view.dispatch({ changes: { from: line.from + at + 1, to: line.from + at + 2, insert } });
      });
    return el;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const hidden = Decoration.replace({});
const syntax = Decoration.mark({ class: "kibako-w-syntax" });

/** What a heading without words is for. */
class Hint extends WidgetType {
  override eq(): boolean {
    return true;
  }
  override toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement("span");
    el.className = "cm-placeholder";
    el.textContent = "Heading";
    return el;
  }
}
const hint = Decoration.widget({ widget: new Hint(), side: 1 });

/** Draws the buttons of a block of code. */
export type DrawBar = (doc: Document, code: () => string) => HTMLElement;

class Bar extends WidgetType {
  constructor(readonly bar: DrawBar) {
    super();
  }
  override eq(): boolean {
    return true;
  }
  override toDOM(view: EditorView): HTMLElement {
    const el = this.bar(view.dom.ownerDocument, () => {
      const at = view.posAtDOM(el);
      const block = blocksIn(view.state).find(({ from, to }) => from <= at && at <= to);
      return block ? codeOf(block) : "";
    });
    // Tab goes on from the words to what comes after them.
    for (const button of el.querySelectorAll("button")) button.tabIndex = -1;
    return el;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/** Lines that are scrolled to together, apart from the words around them. An older Obsidian can't: there they all are. */
const box = (name: string) =>
  BlockWrapper?.create({ tagName: "div", attributes: { class: `kibako-w-scroll ${name}` } });
const codeBox = box("kibako-w-code-box");
const tableBox = box("kibako-w-table-box");

/** The box these words are scrolled in. */
function boxAt(view: EditorView, at: number): Element | null {
  const { node } = view.domAtPos(at);
  // A step up from words; an element can be the line itself.
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return el?.closest(".kibako-w-scroll") ?? null;
}

/** Between the caret and the edge of the box. */
const ROOM = 16;

/** CodeMirror scrolls what is around the editor, never a box inside it. */
const intoBox = EditorView.scrollHandler.of((view) => {
  // Where the caret is can't be read yet: this is asked in the middle of drawing.
  view.requestMeasure({
    key: intoBox,
    read: () => {
      const { head } = view.state.selection.main;
      const box = boxAt(view, head);
      const caret = box && view.coordsAtPos(head);
      if (!box || !caret) return null;
      const { left, right } = box.getBoundingClientRect();
      return { box, by: Math.min(caret.left - left - ROOM, 0) || Math.max(caret.right - right + ROOM, 0) };
    },
    write: (found) => {
      if (found?.by) found.box.scrollLeft += found.by;
    },
  });
  return false;
});

/** The edge of a line is where it ends, not where the box does, which is what CodeMirror would take. */
const inBox =
  (run: Command): Command =>
  (view) => {
    const box = boxAt(view, view.state.selection.main.head);
    return box !== null && box.scrollWidth > box.clientWidth && run(view);
  };
/** To the first word of the line, and from there to its start. */
const toStart =
  (isSelecting: boolean): Command =>
  (view) => {
    const { head, anchor } = view.state.selection.main;
    const { from, text } = view.state.doc.lineAt(head);
    const word = from + text.search(/\S|$/);
    const to = head === word ? from : word;
    view.dispatch({
      selection: { anchor: isSelecting ? anchor : to, head: to },
      scrollIntoView: true,
      userEvent: "select",
    });
    return true;
  };
const start = { run: inBox(toStart(false)), shift: inBox(toStart(true)) };
const end = { run: inBox(cursorLineEnd), shift: inBox(selectLineEnd) };
const edges = keymap.of([
  { key: "Home", ...start },
  { mac: "Cmd-ArrowLeft", ...start },
  { key: "End", ...end },
  { mac: "Cmd-ArrowRight", ...end },
  { mac: "Cmd-Backspace", run: inBox(deleteToLineStart) },
  { mac: "Cmd-Delete", run: inBox(deleteToLineEnd) },
]);

interface Drawing {
  shown: DecorationSet;
  whole: DecorationSet;
  boxes: RangeSet<BlockWrapper>;
}

function draw(view: EditorView, pieces: DrawnPieces, bar: DrawBar): Drawing {
  const { doc, selection } = view.state;
  const { from: start, to: end } = selection.main;
  const shown: Range<Decoration>[] = [];
  const whole: Range<Decoration>[] = [];
  const boxes: Range<BlockWrapper>[] = [];
  for (const { from, to } of blocksIn(view.state)) {
    if (pieces.at(view.state, from)?.isDrawn) continue;
    if (codeBox) boxes.push(codeBox.range(from, to));
    const first = doc.lineAt(from);
    const last = doc.lineAt(to);
    // As high as the space above and below code on the page, so that nothing moves when they show.
    for (const line of first.number === last.number ? [first] : [first, last]) {
      if (!FENCE_ALONE.test(line.text)) continue;
      shown.push(
        Decoration.line({
          class: `kibako-w-fence${line.from === from ? " kibako-w-opens" : ""}`,
        }).range(line.from),
      );
      const isIn = start <= to && end >= from;
      shown.push((isIn ? syntax : hidden).range(line.from, line.to));
    }
    shown.push(Decoration.widget({ widget: new Bar(bar), side: 1 }).range(first.to));
  }
  /** The lines so far of a table that is markdown now. */
  const rows: Line[] = [];
  const endRows = () => {
    const [first] = rows;
    if (first && tableBox) boxes.push(tableBox.range(first.from, rows.at(-1)?.to));
    rows.length = 0;
  };
  const fenced = fenceTracker();
  let count = 0;
  let wasCode = false;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const { from, text } = line;
    const styles: string[] = [];
    const active = start <= line.to && end >= from;
    const code = fenced(text);
    wasCode ||= code;
    const piece = pieces.at(view.state, from);
    if (piece?.isDrawn) {
      endRows();
      continue;
    }
    const table = piece?.is === "table";
    // The columns of a table stand under each other in letters of one width.
    if (code || table || /^\s*(?:>\s*)*\|/.test(text)) {
      shown.push(Decoration.line({ class: `kibako-w-block${code ? " kibako-w-fenced" : ""}` }).range(from));
      if (code) endRows();
      else rows.push(line);
      continue;
    }
    endRows();
    const isUnder = n > 1 && !wasCode && !NO_WORDS.test(doc.line(n - 1).text);
    wasCode = false;
    if (RULE.test(text) && !(isUnder && UNDER.test(text))) {
      shown.push(Decoration.line({ class: `kibako-w-rule${active ? "" : " kibako-w-ruled"}` }).range(from));
      shown.push((active ? syntax : hidden).range(from, from + text.length));
      count = 0;
      continue;
    }
    let after = 0;
    const mark = MARK.exec(text);
    if (mark) {
      const indent = mark[1] ?? mark[4] ?? "";
      const numbered = /\d/.test(mark[2] ?? mark[5] ?? "");
      if (indent === "") count = numbered ? count + 1 : 0;
      after = mark[0].length;
      const box = mark[3];
      const widget = new Mark(
        box === undefined ? (numbered ? "number" : "bullet") : box === " " ? "box" : "ticked",
        numbered ? (indent === "" ? String(count) : (/\d+/.exec(text)?.[0] ?? "")) : "",
      );
      const replaced = Decoration.replace({ widget }).range(from, from + after);
      shown.push(replaced);
      whole.push(replaced);
      styles.push(
        "kibako-w-item",
        ...(indent ? ["kibako-w-in"] : []),
        ...(box && box !== " " ? ["kibako-w-done"] : []),
      );
      const date = DATE.exec(text.slice(after));
      if (date)
        shown.push(
          Decoration.mark({ class: "kibako-w-date" }).range(from + after, from + after + date[0].length),
        );
    } else if (text.trim() === "") styles.push("kibako-w-blank");
    else if (!/^\s/.test(text)) count = 0;
    const heading = HEADING.exec(text);
    if (heading) {
      after = heading[0].length;
      styles.push("kibako-w-heading", `kibako-w-h${heading[1]?.length}`);
      if (n === 1 && text.trim() === "##") shown.push(hint.range(line.to));
      if (!active && text.length > after) shown.push(hidden.range(from, from + after));
      else shown.push(syntax.range(from, from + after));
    }
    const quote = QUOTE.exec(text);
    if (quote) {
      after = quote[0].length;
      styles.push("kibako-w-quoted");
      if (!active) shown.push(hidden.range(from, from + after));
      else shown.push(syntax.range(from, from + after));
    }
    if (styles.length > 0) shown.push(Decoration.line({ class: styles.join(" ") }).range(from));
    /** Marks taken by one pattern are not read by the next: a star in code is a star. */
    const taken: [number, number][] = [];
    for (const [pattern, style] of INLINE)
      for (const m of text.matchAll(pattern)) {
        const [all, open = "", words = "", close = ""] = m;
        const at = m.index;
        if (at < after) continue;
        const inner = at + open.length;
        const tail = inner + words.length;
        const pieces: [number, number][] = [
          [at, inner],
          [tail, tail + close.length],
        ];
        if (taken.some(([a, z]) => pieces.some(([b, y]) => b < z && y > a))) continue;
        taken.push(...(style === "kibako-w-code" ? [[at, at + all.length] as [number, number]] : pieces));
        shown.push(Decoration.mark({ class: style }).range(from + inner, from + tail));
        const near = start <= from + at + all.length && end >= from + at;
        for (const [a, z] of pieces) shown.push((near ? syntax : hidden).range(from + a, from + z));
      }
  }
  endRows();
  return {
    shown: Decoration.set(shown, true),
    whole: Decoration.set(whole, true),
    boxes: RangeSet.of(boxes, true),
  };
}

const drawing = (pieces: DrawnPieces, bar: DrawBar) =>
  ViewPlugin.fromClass(
    class {
      drawn: ReturnType<typeof draw>;
      constructor(view: EditorView) {
        this.drawn = draw(view, pieces, bar);
      }
      update(update: ViewUpdate) {
        // Not while an input method is putting a character together: it would lose it.
        if (update.view.composing) {
          this.drawn = {
            shown: this.drawn.shown.map(update.changes),
            whole: this.drawn.whole.map(update.changes),
            boxes: this.drawn.boxes.map(update.changes),
          };
        } else if (update.docChanged || update.selectionSet || pieces.changed(update) || !this.settled)
          this.drawn = draw(update.view, pieces, bar);
        this.settled = !update.view.composing;
      }
      settled = true;
    },
    {
      decorations: (plugin) => plugin.drawn.shown,
      provide: (plugin) => [
        EditorView.atomicRanges.of((view) => view.plugin(plugin)?.drawn.whole ?? Decoration.none),
        EditorView.blockWrappers?.of((view) => view.plugin(plugin)?.drawn.boxes ?? RangeSet.empty) ?? [],
      ],
    },
  );

/** The next line of a list goes on like this one; an empty one ends it, or the writing where all is one list. */
function enter(item: string | undefined, leave: () => void): Command {
  return (view) => {
    const { state } = view;
    const { from, to, empty } = state.selection.main;
    const line = state.doc.lineAt(from);
    const mark = MARK.exec(line.text);
    const rest = mark ? line.text.slice(mark[0].length) : "";
    const dated = item !== undefined && DATE.test(item.replace(/^\S+\s/, ""));
    if (mark && empty && (rest.trim() === "" || (dated && rest.replace(DATE, "").trim() === ""))) {
      if (item === undefined) {
        view.dispatch({ changes: { from: line.from, to: line.to } });
        return true;
      }
      const alone = state.doc.lines === 1;
      const before = Math.max(line.from - 1, 0);
      if (!alone) view.dispatch({ changes: { from: before, to: line.from === 0 ? line.to + 1 : line.to } });
      leave();
      return true;
    }
    if (mark && from < line.from + mark[0].length) return false;
    const quote = QUOTE.exec(line.text);
    const number = /^\d+/.exec((mark?.[2] ?? "") as string);
    const heading = HEADING.exec(line.text)?.[0].length ?? 0;
    const next = !mark
      ? from < line.from + heading
        ? ""
        : (item ?? quote?.[0] ?? "")
      : dated && item
        ? item
        : `${mark[1] ?? ""}${number ? `${Number(number[0]) + 1}${mark[2]?.slice(number[0].length)}` : mark[2]} ${mark[3] === undefined ? "" : "[ ] "}`;
    view.dispatch({
      changes: { from, to, insert: `\n${next}` },
      selection: { anchor: from + 1 + next.length },
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  };
}

/** At the start of an item, it joins the one before: its mark is not something to be deleted on its own. */
const backspace: Command = (view) => {
  const { state } = view;
  const { from, empty } = state.selection.main;
  const line = state.doc.lineAt(from);
  const mark = MARK.exec(line.text);
  if (codeIn(state, from, from).lines.length > 0) return false;
  if (!empty || !mark || from !== line.from + mark[0].length || line.number === 1) return false;
  // Nor is it part of the heading over the list.
  if (HEADING.test(state.doc.line(line.number - 1).text)) return false;
  view.dispatch({
    changes: { from: line.from - 1, to: from },
    selection: { anchor: line.from - 1 },
    userEvent: "delete.backward",
  });
  return true;
};

const FENCE = /^(?:[\s>]|[-*+]\s|\d+[.)]\s)*(?:`{3,}|~{3,})/;

/** The lines of code among those from one place to another, without their fences, and whether what follows is code. */
function codeIn(state: EditorState, from: number, to: number): { lines: Line[]; next: boolean } {
  const { doc } = state;
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(to);
  const fenced = fenceTracker();
  const lines: Line[] = [];
  for (let n = 1; n <= last.number; n++) {
    const line = doc.line(n);
    const code = fenced(line.text) && !FENCE.test(line.text);
    // A line that is chosen up to its very start is not part of it.
    if (code && n >= first && (n === first || to > line.from)) lines.push(line);
  }
  return { lines, next: fenced(`${indentOf(last.text)}.`) };
}

const indentOf = (text: string): string => /^[ \t]*/.exec(text)?.[0] ?? "";

/** One step in, the way the code around it has it. */
function stepOf(state: EditorState, at: number): string {
  const own = state.doc.lineAt(at);
  const indents = [indentOf(own.text)];
  for (const way of [-1, 1])
    for (let n = own.number + way; n >= 1 && n <= state.doc.lines; n += way) {
      const { text } = state.doc.line(n);
      if (FENCE.test(text)) break;
      indents.push(indentOf(text));
    }
  if (indents.some((indent) => indent.startsWith("\t"))) return "\t";
  return indents.some((indent) => indent.length === 2) ? "  " : "    ";
}

/** Tab in code: one step in at the caret, or for every line that is chosen. Elsewhere it moves on. */
const stepIn: Command = (view) => {
  const { state } = view;
  const { from, to, empty } = state.selection.main;
  const { lines } = codeIn(state, from, to);
  const [first] = lines;
  if (!first) return false;
  const step = stepOf(state, first.from);
  if (empty) {
    const insert = step === "\t" ? step : " ".repeat(step.length - ((from - first.from) % step.length));
    view.dispatch(state.replaceSelection(insert), { scrollIntoView: true, userEvent: "input" });
  } else {
    const changes = state.changes(
      lines.flatMap((line) => (line.text.trim() === "" ? [] : [{ from: line.from, insert: step }])),
    );
    view.dispatch({ changes, selection: state.selection.map(changes, 1), userEvent: "input.indent" });
  }
  return true;
};

const stepOut: Command = (view) => {
  const { state } = view;
  const { from, to } = state.selection.main;
  const { lines } = codeIn(state, from, to);
  const [first] = lines;
  if (!first) return false;
  const step = stepOf(state, first.from);
  const changes = lines.flatMap((line) => {
    const out = line.text.startsWith("\t")
      ? 1
      : Math.min(/^ */.exec(line.text)?.[0].length ?? 0, step.length);
    return out > 0 ? [{ from: line.from, to: line.from + out }] : [];
  });
  view.dispatch({ changes, userEvent: "delete.dedent" });
  return true;
};

/** The next line of code starts as far in as this one. */
const enterCode: Command = (view) => {
  const { state } = view;
  const { from, to } = state.selection.main;
  if (!codeIn(state, from, from).next) return false;
  const line = state.doc.lineAt(from);
  const insert = `\n${indentOf(line.text).slice(0, from - line.from)}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
};

/** In the empty start of a line of code, back to the step before. */
const backspaceCode: Command = (view) => {
  const { state } = view;
  const { from, empty } = state.selection.main;
  const [line] = codeIn(state, from, from).lines;
  if (!line || !empty || !/^ +$/.test(line.text.slice(0, from - line.from))) return false;
  const { length } = stepOf(state, from).replace("\t", "    ");
  const back = (from - line.from) % length || length;
  view.dispatch({ changes: { from: from - back, to: from }, userEvent: "delete.backward" });
  return true;
};

/** Puts marks around what is chosen, or takes them off again. */
const around =
  (mark: string): Command =>
  (view) => {
    view.dispatch(
      view.state.changeByRange((range) => {
        const { from, to } = range;
        const { doc } = view.state;
        const n = mark.length;
        if (doc.sliceString(from - n, from) === mark && doc.sliceString(to, to + n) === mark)
          return {
            changes: [
              { from: from - n, to: from },
              { from: to, to: to + n },
            ],
            range: EditorSelection.range(from - n, to - n),
          };
        return {
          changes: [
            { from, insert: mark },
            { from: to, insert: mark },
          ],
          range: EditorSelection.range(from + n, to + n),
        };
      }),
    );
    return true;
  };

export interface SectionEditorOptions {
  parent: HTMLElement;
  value: string;
  at: number | null;
  item?: string;
  look: string;
  label: string;
  /** What could be meant by the end of these words, such as "@pri" or "[[Pri". */
  offer?: (before: string) => Offered | null;
  attach: (file: File) => Promise<{ ok: true; link: string } | { ok: false; message: string }>;
  prism: () => Promise<Prism>;
  /** Draws a table or a callout the way the page does. */
  draw: DrawMarkdown;
  bar: DrawBar;
  /** A callout says something else now. */
  onCallout?: (was: string, is: string) => void;
  onChange: (words: string) => void;
  onLeave: () => void;
  onBeside?: (isBeside: boolean) => void;
}

export interface Offered {
  /** Where in the words the link would start. */
  at: number;
  options: { name: string; about: string; link: string }[];
}

/** Kibako AI, also its tab: a person goes there in the middle of writing, to ask about it. And its menus. */
const BESIDE = '[data-type="kibako-ask"], .menu';
const isBeside = (at: EventTarget | null) => at instanceof Element && at.closest(BESIDE) !== null;

/** Knows when the person goes to what belongs beside the page, and says when they go anywhere else from there. */
function whileBeside(editor: HTMLElement, onLeave: () => void) {
  const doc = editor.ownerDocument;
  let pressed: EventTarget | null = null;
  let isThere = false;
  const look = ({ type, target }: Event) => {
    if (type === "pointerdown") {
      pressed = target;
      // The focus goes with the press; a later one goes somewhere by itself.
      setTimeout(() => {
        pressed = null;
      });
    }
    if (!isThere || isBeside(target) || editor.contains(target as Node)) return;
    isThere = false;
    onLeave();
  };
  doc.addEventListener("pointerdown", look, true);
  doc.addEventListener("focusin", look, true);
  return {
    /** `to`: what has the focus now; null when that is nothing, as after a press on plain words. */
    starts: (to: EventTarget | null): boolean => {
      isThere = isBeside(to ?? pressed);
      return isThere;
    },
    ends: (): boolean => {
      const was = isThere;
      isThere = false;
      pressed = null;
      return was;
    },
    destroy: () => {
      doc.removeEventListener("pointerdown", look, true);
      doc.removeEventListener("focusin", look, true);
    },
  };
}

export function sectionEditor(options: SectionEditorOptions): EditorView {
  const { parent, value, at, item, look, label, offer, attach, prism, onChange, onLeave, onBeside } = options;
  const pieces = drawnPieces(options.draw, options.onCallout ?? (() => {}));
  const complete = (context: CompletionContext): CompletionResult | null => {
    const found = offer?.(context.state.sliceDoc(0, context.pos));
    if (!found) return null;
    return {
      from: found.at,
      filter: false,
      options: found.options.map(({ name, about, link }) => ({
        label: name,
        detail: about,
        apply: (view: EditorView, _: unknown, from: number, to: number) => {
          const closed =
            view.state.sliceDoc(to, to + 2) === "]]" && view.state.sliceDoc(from, from + 2) === "[[";
          view.dispatch({
            changes: { from, to: closed ? to + 2 : to, insert: link },
            selection: { anchor: from + link.length },
            userEvent: "input.complete",
          });
        },
      })),
    };
  };
  const leave: Command = (view) => {
    // Leaving is what the blur says; it comes once.
    view.contentDOM.blur();
    return true;
  };
  const beside = whileBeside(parent, onLeave);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: value,
      selection: { anchor: Math.min(at ?? value.length, value.length) },
      extensions: [
        history(),
        pieces.extension,
        drawing(pieces, options.bar),
        intoBox,
        codeColours(prism),
        EditorView.lineWrapping,
        EditorView.editorAttributes.of({ class: `kibako-write kibako-write-${look}` }),
        EditorView.contentAttributes.of({
          "aria-label": label,
          autocapitalize: "sentences",
          autocorrect: "on",
          spellcheck: "true",
        }),
        placeholder("Write…"),
        // Before the list of notes takes the key, which it does while it is only being looked for.
        Prec.highest(
          keymap.of([{ key: "Escape", run: (v) => completionStatus(v.state) !== "active" && leave(v) }]),
        ),
        autocompletion({ override: [complete], icons: false, activateOnTyping: true }),
        Prec.high(
          keymap.of([
            { key: "Tab", run: stepIn, shift: stepOut },
            { key: "Enter", run: enterCode, shift: enterCode },
            { key: "Backspace", run: backspaceCode },
          ]),
        ),
        Prec.high(edges),
        ...(item === undefined ? [] : [Prec.high(keymap.of([{ key: "Backspace", run: backspace }]))]),
        keymap.of([
          { key: "Enter", run: enter(item, () => view.contentDOM.blur()) },
          { key: "Shift-Enter", run: (v) => insertUnder(v, item !== undefined) },
          { key: "Mod-Enter", run: leave },
          { key: "Mod-b", run: around("**") },
          { key: "Mod-i", run: around("*") },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChange(update.state.doc.toString());
        }),
        ViewPlugin.define(() => ({ destroy: beside.destroy })),
        EditorView.domEventHandlers({
          paste: (event, v) => pictures(v, event.clipboardData, v.state.selection.main.head, attach),
          drop: (event, v) =>
            pictures(
              v,
              event.dataTransfer,
              placeOn(v, event) ?? v.posAtCoords({ x: event.clientX, y: event.clientY }),
              attach,
            ),
          blur: (event, v) => {
            // The window lost the focus, not the words.
            const doc = v.dom.ownerDocument;
            if (!doc.hasFocus() && v.dom.contains(doc.activeElement)) return;
            if (!beside.starts(event.relatedTarget)) return onLeave();
            onBeside?.(true);
          },
          focus: () => {
            if (beside.ends()) onBeside?.(false);
          },
        }),
      ],
    }),
  });
  view.focus();
  return view;
}

/** Pictures that are pasted or dropped are kept in the vault, and shown where they were put. */
function pictures(
  view: EditorView,
  from: DataTransfer | null,
  at: number | null,
  attach: SectionEditorOptions["attach"],
): boolean {
  const files = [...(from?.files ?? [])].filter((file) => file.type.startsWith("image/"));
  if (files.length === 0 || at === null) return false;
  void (async () => {
    for (const file of files) {
      const result = await attach(file);
      if (!result.ok || !view.dom.isConnected) continue;
      const to = Math.min(at, view.state.doc.length);
      view.dispatch({ changes: { from: to, insert: `!${result.link}` }, userEvent: "input.paste" });
    }
  })();
  return true;
}

/** One more line of the same item. */
function insertUnder(view: EditorView, listed: boolean): boolean {
  const { from, to } = view.state.selection.main;
  const insert = listed ? "\n  " : "\n";
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent: "input",
  });
  return true;
}
