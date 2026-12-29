// Tables in a section while it is written in: drawn as on the page, and as markdown only where the person is.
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
import { placeInTable, tableAt } from "@core/views";

/** Draws markdown into an element; `remove` lets go of what was drawn. */
export type DrawMarkdown = (words: string, into: HTMLElement) => { done: Promise<void>; remove: () => void };

interface Table {
  from: number;
  to: number;
  words: string;
}

/** The tables Obsidian would draw on the page. One right under words belongs to them; one further in, to a list. */
function tablesIn({ doc }: EditorState): Table[] {
  const lines = doc.toString().split("\n");
  const fenced = fenceTracker();
  const code = lines.map((line) => fenced(line));
  const tables: Table[] = [];
  let from = 0;
  let free = true;
  for (let n = 0; n < lines.length; n++) {
    const head = lines[n] ?? "";
    const rows = free && !code[n] && /^[^\s>]/.test(head) ? tableAt(lines, n) : 0;
    if (rows > 0) {
      const words = lines.slice(n, n + rows).join("\n");
      tables.push({ from, to: from + words.length, words });
      from += words.length + 1;
      n += rows - 1;
      free = false;
      continue;
    }
    from += head.length + 1;
    free = code[n] || head.trim() === "" || /^#{1,6}[ \t]/.test(head);
  }
  return tables;
}

/** After a change that gave tables another height: scrolls so that the caret is at `y`, where the person looks. */
function keepAt(view: EditorView, y: number): void {
  let pane = view.dom.parentElement;
  while (
    pane &&
    !(pane.scrollHeight > pane.clientHeight && /auto|scroll/.test(getComputedStyle(pane).overflowY))
  )
    pane = pane.parentElement;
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

class DrawnTable extends WidgetType {
  constructor(
    readonly words: string,
    readonly draw: DrawMarkdown,
  ) {
    super();
  }

  override eq(other: DrawnTable): boolean {
    return other.words === this.words;
  }

  override get estimatedHeight(): number {
    return this.words.split("\n").length * 32;
  }

  override toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement("div");
    el.className = "kibako-w-table prose-note markdown-rendered";
    const { done, remove } = this.draw(this.words, el);
    removers.set(el, remove);
    wordsOf.set(el, this.words);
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
const wordsOf = new WeakMap<HTMLElement, string>();
const hasFiles = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes("Files") ?? false;

/** The place that was pressed on a table that is drawn; null anywhere else. */
export function placeOn(view: EditorView, event: MouseEvent): number | null {
  const el = (event.target as Element).closest<HTMLElement>(".kibako-w-table");
  const words = el && wordsOf.get(el);
  return el && words !== null && words !== undefined
    ? view.posAtDOM(el) + placeInTable(el, words, event)
    : null;
}

interface Tables {
  all: Table[];
  /** Those that are drawn. */
  drawn: DecorationSet;
  /** While a press goes on nothing changes its height: what is pressed would move from under it. */
  isHeld: boolean;
}

const hold = StateEffect.define<boolean>();

const field = (draw: DrawMarkdown) => {
  const drawnOf = (state: EditorState, all: Table[], stays: (table: Table) => boolean): DecorationSet => {
    const { from, to } = state.selection.main;
    return Decoration.set(
      all
        .filter((table) => (to < table.from || from > table.to) && !stays(table))
        .map((table) =>
          Decoration.replace({ widget: new DrawnTable(table.words, draw), block: true }).range(
            table.from,
            table.to,
          ),
        ),
    );
  };
  return StateField.define<Tables>({
    create: (state) => {
      const all = tablesIn(state);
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
      const all = tablesIn(tr.state);
      const before = was.drawn.map(tr.changes);
      // Its next row may be on its way on the line below it.
      const next = tr.state.doc.lineAt(tr.state.selection.main.head).from - 1;
      const stays = ({ from, to }: Table) => {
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

/** Up and down go into a table that is drawn, not past it. */
const into =
  (tables: StateField<Tables>, way: 1 | -1): Command =>
  (view) => {
    const { selection, doc } = view.state;
    const { drawn } = view.state.field(tables);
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

const holding = (tables: StateField<Tables>) =>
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
        const { isHeld, drawn } = view.state.field(tables);
        if (!isHeld) return;
        const { head } = view.state.selection.main;
        const at = view.coordsAtPos(head);
        // Where the press put the caret is where it was pressed, whatever moved since.
        const y = head !== was ? event.clientY : at && (at.top + at.bottom) / 2;
        view.dispatch({ effects: hold.of(false) });
        if (y !== null && !RangeSet.eq([drawn], [view.state.field(tables).drawn])) keepAt(view, y);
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

export type DrawnTables = ReturnType<typeof drawnTables>;

export function drawnTables(draw: DrawMarkdown) {
  const tables = field(draw);
  return {
    extension: [
      tables,
      holding(tables),
      Prec.high(
        keymap.of([
          { key: "ArrowDown", run: into(tables, 1) },
          { key: "ArrowUp", run: into(tables, -1) },
        ]),
      ),
    ],
    changed: ({ startState, state }: ViewUpdate) =>
      startState.field(tables).drawn !== state.field(tables).drawn,
    /** Whether the line that starts here is part of a table, and whether that is drawn. */
    at: (state: EditorState, line: number): "drawn" | "words" | null => {
      const { all, drawn } = state.field(tables);
      const table = all.find(({ from, to }) => from <= line && line <= to);
      if (!table) return null;
      let isDrawn = false;
      drawn.between(table.from, table.to, () => {
        isDrawn = true;
      });
      return isDrawn ? "drawn" : "words";
    },
  };
}
