// Tables and callouts in a section while it is written in: drawn as on the page, and as markdown only where the
// person is.
import {
  type EditorState,
  Prec,
  RangeSet,
  StateEffect,
  StateField,
  type Transaction,
} from "@codemirror/state";
import {
  type Command,
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { fenceTracker } from "@core/vault";
import { calloutAt, placeInCallout, placeInTable, tableAt } from "@core/views";
import { paneOf } from "./pane.ts";

/** Draws markdown into an element; `remove` lets go of what was drawn. */
export type DrawMarkdown = (words: string, into: HTMLElement) => { done: Promise<void>; remove: () => void };

interface Piece {
  is: "table" | "callout";
  from: number;
  to: number;
  words: string;
}

/**
 * What Obsidian would draw on the page. A table right under words belongs to them, and one further in to a list. A
 * callout needs no space above it.
 */
function piecesIn({ doc }: EditorState): Piece[] {
  const lines = doc.toString().split("\n");
  const fenced = fenceTracker();
  const code = lines.map((line) => fenced(line));
  const pieces: Piece[] = [];
  let from = 0;
  let free = true;
  for (let n = 0; n < lines.length; n++) {
    const head = lines[n] ?? "";
    const rows = free && !code[n] && /^[^\s>]/.test(head) ? tableAt(lines, n) : 0;
    const count = rows || (code[n] ? 0 : calloutAt(lines, n));
    if (count > 0) {
      const words = lines.slice(n, n + count).join("\n");
      pieces.push({ is: rows > 0 ? "table" : "callout", from, to: from + words.length, words });
      from += words.length + 1;
      n += count - 1;
      free = false;
      continue;
    }
    from += head.length + 1;
    free = code[n] || head.trim() === "" || /^#{1,6}[ \t]/.test(head);
  }
  return pieces;
}

/** After a change that gave what is drawn another height: scrolls so that the caret is at `y`, where the person looks. */
function keepAt(view: EditorView, y: number): void {
  const pane = paneOf(view.dom);
  if (!pane) return;
  const { head } = view.state.selection.main;
  // In a long table the lines out of sight are one gap, which has its true height only some frames later. Until then
  // the editor's own sum says where the caret will be.
  const place = (frames: number, still: number) => {
    // Asking for a place makes the editor measure at once.
    view.requestMeasure();
    const at = view.coordsAtPos(head);
    const isDrawn = Math.abs(view.contentDOM.offsetHeight - view.contentHeight) < 2;
    const { top } = view.lineBlockAt(head);
    const now =
      at && isDrawn ? (at.top + at.bottom) / 2 : view.documentTop + top + view.defaultLineHeight / 2;
    const off = now - y;
    const isThere = isDrawn && Math.abs(off) < 1;
    if (Math.abs(off) >= 1) pane.scrollTop += off;
    if (frames === 0 || (isThere && still === 2)) return;
    view.dom.ownerDocument.defaultView?.requestAnimationFrame(() => {
      if (view.dom.isConnected && view.state.selection.main.head === head)
        place(frames - 1, isThere ? still + 1 : 0);
    });
  };
  place(20, 0);
}

class Drawn extends WidgetType {
  constructor(
    readonly piece: Piece,
    readonly draw: DrawMarkdown,
  ) {
    super();
  }

  override eq(other: Drawn): boolean {
    return other.piece.words === this.piece.words;
  }

  override get estimatedHeight(): number {
    const { is, words } = this.piece;
    // Folded away, as most are that can be.
    if (is === "callout" && FOLDED.test(words)) return 56;
    return words.split("\n").length * 32;
  }

  override toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement("div");
    el.className = `kibako-w-drawn kibako-w-${this.piece.is} prose-note markdown-rendered`;
    const { done, remove } = this.draw(this.piece.words, el);
    removers.set(el, remove);
    piecesOf.set(el, this.piece);
    const measure = () => view.requestMeasure();
    void done.then(measure);
    // Pictures come later.
    el.addEventListener("load", measure, true);
    // The words keep the focus.
    el.addEventListener("mousedown", (event) => event.preventDefault());
    // Or a file can't be dropped where nothing is typed.
    el.addEventListener("dragover", (event) => {
      if (hasFiles(event)) event.preventDefault();
    });
    el.addEventListener("click", (event) => {
      const pressed = event.target as Element;
      // Obsidian opens and closes it.
      if (pressed.closest(".callout.is-collapsible > .callout-title") && !pressed.closest("a")) return;
      // A link is words here, like those around the table.
      event.preventDefault();
      event.stopPropagation();
      const head = placeOn(view, event) ?? view.posAtDOM(el);
      const { anchor } = view.state.selection.main;
      view.dispatch({
        selection: { anchor: event.shiftKey ? anchor : head, head },
        userEvent: "select",
      });
      view.focus();
      keepAt(view, event.clientY);
    });
    return el;
  }

  override destroy(el: HTMLElement): void {
    removers.get(el)?.();
  }

  /** A picture that is dropped on it goes into a cell. */
  override ignoreEvent(event: Event): boolean {
    return event.type !== "drop" || !hasFiles(event as DragEvent);
  }
}
const removers = new WeakMap<HTMLElement, () => void>();
const piecesOf = new WeakMap<HTMLElement, Piece>();
const FOLDED = /^>[ \t]*\[![^\]]*\]-/;
const hasFiles = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes("Files") ?? false;

/** The place that was pressed on something that is drawn; null anywhere else. */
export function placeOn(view: EditorView, event: MouseEvent): number | null {
  const el = (event.target as Element).closest<HTMLElement>(".kibako-w-drawn");
  const piece = el && piecesOf.get(el);
  if (!el || !piece) return null;
  return view.posAtDOM(el) + (piece.is === "table" ? placeInTable : placeInCallout)(el, piece.words, event);
}

interface Pieces {
  all: Piece[];
  /** Those that are drawn. */
  drawn: DecorationSet;
  /** While a press goes on nothing changes its height: what is pressed would move from under it. */
  isHeld: boolean;
}

const hold = StateEffect.define<boolean>();

const field = (draw: DrawMarkdown) => {
  const drawnOf = (state: EditorState, all: Piece[], stays: (piece: Piece) => boolean): DecorationSet => {
    const { from, to } = state.selection.main;
    return Decoration.set(
      all
        .filter((piece) => (to < piece.from || from > piece.to) && !stays(piece))
        .map((piece) =>
          Decoration.replace({ widget: new Drawn(piece, draw), block: true }).range(piece.from, piece.to),
        ),
    );
  };
  return StateField.define<Pieces>({
    create: (state) => {
      const all = piecesIn(state);
      return { all, drawn: drawnOf(state, all, () => false), isHeld: false };
    },
    update: (was, tr: Transaction) => {
      // Keys and changes don't wait for a press whose end may never be heard of.
      const goesOn = was.isHeld && !tr.docChanged && (!tr.selection || tr.isUserEvent("select.pointer"));
      const isHeld = tr.effects.reduce((now, effect) => (effect.is(hold) ? effect.value : now), goesOn);
      if (!tr.docChanged) {
        if (isHeld || (!was.isHeld && !tr.selection)) return isHeld === was.isHeld ? was : { ...was, isHeld };
        return { all: was.all, drawn: drawnOf(tr.state, was.all, () => false), isHeld };
      }
      const all = piecesIn(tr.state);
      const before = was.drawn.map(tr.changes);
      // The next row of a table, or line of a callout, may be on its way on the line below it.
      const next = tr.state.doc.lineAt(tr.state.selection.main.head).from - 1;
      const stays = ({ from, to }: Piece) => {
        let isDrawn = false;
        before.between(from, to, () => {
          isDrawn = true;
        });
        return to === next && !isDrawn;
      };
      return { all, drawn: drawnOf(tr.state, all, stays), isHeld };
    },
    provide: (self) => EditorView.decorations.from(self, ({ drawn }) => drawn),
  });
};

/** Up and down go into what is drawn, not past it. */
const into =
  (pieces: StateField<Pieces>, way: 1 | -1): Command =>
  (view) => {
    const { selection, doc } = view.state;
    const { drawn } = view.state.field(pieces);
    if (!selection.main.empty || drawn.size === 0) return false;
    const { head } = selection.main;
    const to = view.moveVertically(selection.main, way > 0).head;
    let at: number | null = null;
    drawn.between(Math.min(head, to), Math.max(head, to), (a, z) => {
      if (way > 0) at ??= a;
      else at = doc.lineAt(z).from;
    });
    if (at === null) return false;
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select" });
    return true;
  };

const holding = (pieces: StateField<Pieces>) =>
  ViewPlugin.define((view) => {
    const doc = view.dom.ownerDocument;
    let isGone = false;
    let isDown = false;
    let was = 0;
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      isDown = true;
      was = view.state.selection.main.head;
      view.dispatch({ effects: hold.of(true) });
    };
    const up = (event: MouseEvent) => {
      if (!isDown) return;
      isDown = false;
      // The editor reads the place once more when the press ends.
      setTimeout(() => {
        if (isGone || isDown) return;
        const { isHeld, drawn } = view.state.field(pieces);
        if (!isHeld) return;
        const { head } = view.state.selection.main;
        const at = view.coordsAtPos(head);
        // Where the press put the caret is where it was pressed, whatever moved since.
        const y = head !== was ? event.clientY : at && (at.top + at.bottom) / 2;
        view.dispatch({ effects: hold.of(false) });
        if (y !== null && !RangeSet.eq([drawn], [view.state.field(pieces).drawn])) keepAt(view, y);
      });
    };
    view.dom.addEventListener("pointerdown", down, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
    // A menu may keep the end of the press to itself.
    doc.addEventListener("contextmenu", up, true);
    return {
      destroy: () => {
        isGone = true;
        view.dom.removeEventListener("pointerdown", down, true);
        doc.removeEventListener("pointerup", up, true);
        doc.removeEventListener("pointercancel", up, true);
        doc.removeEventListener("contextmenu", up, true);
      },
    };
  });

export type DrawnPieces = ReturnType<typeof drawnPieces>;

/** `onCallout`: a callout was written in. */
export function drawnPieces(draw: DrawMarkdown, onCallout: (was: string, is: string) => void) {
  const pieces = field(draw);
  return {
    extension: [
      pieces,
      holding(pieces),
      EditorView.updateListener.of(({ docChanged, startState, state }) => {
        if (!docChanged) return;
        const [was, is] = [startState, state].map((now) => {
          const { head } = now.selection.main;
          return now
            .field(pieces)
            .all.find((piece) => piece.is === "callout" && piece.from <= head && head <= piece.to);
        });
        if (was && is && was.words !== is.words) onCallout(was.words, is.words);
      }),
      Prec.high(
        keymap.of([
          { key: "ArrowDown", run: into(pieces, 1) },
          { key: "ArrowUp", run: into(pieces, -1) },
        ]),
      ),
    ],
    changed: ({ startState, state }: ViewUpdate) =>
      startState.field(pieces).drawn !== state.field(pieces).drawn,
    /** What the line that starts here is part of, and whether that is drawn. */
    at: (state: EditorState, line: number): { is: Piece["is"]; isDrawn: boolean } | null => {
      const { all, drawn } = state.field(pieces);
      const piece = all.find(({ from, to }) => from <= line && line <= to);
      if (!piece) return null;
      let isDrawn = false;
      drawn.between(piece.from, piece.to, () => {
        isDrawn = true;
      });
      return { is: piece.is, isDrawn };
    },
  };
}
