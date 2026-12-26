// Colours for the code in a section while it is written in: the ones Obsidian gives it on the page, since both
// come from the same Prism and its classes.
import { type EditorState, type Range, StateEffect } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  type PluginValue,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { fenceTracker } from "@core/vault";

/** What is used of Prism, which Obsidian brings and loads when code is first shown. */
export interface Prism {
  languages: Record<string, unknown>;
  highlight(code: string, grammar: unknown, language: string): string;
}

/** Reading more than this again at every key would be felt. */
const LONGEST = 30_000;
const OPENS = /(`{3,}|~{3,})\s*([\w-]*)/;
const CLOSES = /^[\s>]*(`{3,}|~{3,})\s*$/;
const QUOTED = /^\s*(?:>\s?)+/;

interface Block {
  language: string;
  /** Its lines without the marks of a quote around them, and where each starts in the section. */
  lines: { text: string; from: number }[];
}

function blocksIn({ doc }: EditorState): Block[] {
  const fenced = fenceTracker();
  const blocks: Block[] = [];
  let open: (Block & { mark: string; quoted: boolean }) | null = null;
  for (let n = 1; n <= doc.lines; n++) {
    const { text, from } = doc.line(n);
    if (!fenced(text)) {
      open = null;
      continue;
    }
    if (!open) {
      const [, mark = "", language = ""] = OPENS.exec(text) ?? [];
      open = { mark, quoted: QUOTED.test(text), language: language.toLowerCase(), lines: [] };
      blocks.push(open);
      continue;
    }
    const end = CLOSES.exec(text)?.[1];
    if (end?.startsWith(open.mark)) {
      open = null;
      continue;
    }
    const marks = open.quoted ? (QUOTED.exec(text)?.[0].length ?? 0) : 0;
    open.lines.push({ text: text.slice(marks), from: from + marks });
  }
  return blocks;
}

/** A run of one colour, in letters from the start of the code; one inside another comes after it. */
type Run = [from: number, to: number, style: string];

function runsOf(prism: Prism, language: string, code: string, view: Window & typeof globalThis): Run[] {
  const grammar = Object.hasOwn(prism.languages, language) ? prism.languages[language] : undefined;
  if (!grammar || typeof grammar === "function" || code.length > LONGEST) return [];
  const html = `<code>${prism.highlight(code, grammar, language)}</code>`;
  const root = new view.DOMParser().parseFromString(html, "text/html").body;
  const runs: Run[] = [];
  let at = 0;
  const read = (node: Node) => {
    if (node.nodeType === 3) at += node.nodeValue?.length ?? 0;
    const run: Run | null =
      node.nodeName === "SPAN" ? [at, at, (node as Element).getAttribute("class") ?? ""] : null;
    if (run) runs.push(run);
    node.childNodes.forEach(read);
    if (run) run[1] = at;
  };
  read(root);
  // Letters that were lost on the way would put every colour after them in the wrong place.
  return at === code.length ? runs : [];
}

const arrived = StateEffect.define<null>();

export const codeColours = (load: () => Promise<Prism>) =>
  ViewPlugin.fromClass(
    class implements PluginValue {
      drawn: DecorationSet = Decoration.none;
      prism: Prism | null = null;
      asked = false;
      gone = false;
      stale = false;
      /** What was read the last time, by its words: a key changes one block at most. */
      known = new Map<string, Run[]>();

      constructor(readonly view: EditorView) {
        this.draw();
      }

      update(update: ViewUpdate) {
        const now = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(arrived)));
        if (update.docChanged) this.drawn = this.drawn.map(update.changes);
        this.stale ||= update.docChanged || now;
        // Not while an input method is putting a character together: it would lose it.
        if (this.stale && !update.view.composing) this.draw();
      }

      destroy() {
        this.gone = true;
      }

      draw() {
        this.stale = false;
        const blocks = blocksIn(this.view.state).filter(({ language }) => language !== "");
        const { prism } = this;
        const window = this.view.dom.ownerDocument.defaultView;
        if (!prism || !window) {
          if (blocks.length > 0) this.ask();
          return;
        }
        const known = new Map<string, Run[]>();
        const marks: Range<Decoration>[] = [];
        for (const { language, lines } of blocks) {
          const code = lines.map(({ text }) => text).join("\n");
          const key = `${language}\n${code}`;
          const runs = this.known.get(key) ?? runsOf(prism, language, code, window);
          known.set(key, runs);
          const starts: number[] = [];
          let start = 0;
          for (const { text } of lines) {
            starts.push(start);
            start += text.length + 1;
          }
          let first = 0;
          for (const [from, to, style] of runs) {
            while ((starts[first + 1] ?? Number.POSITIVE_INFINITY) <= from) first += 1;
            for (let i = first; i < lines.length && (starts[i] as number) < to; i++) {
              const line = lines[i] as Block["lines"][number];
              const a = Math.max(from - (starts[i] as number), 0);
              const z = Math.min(to - (starts[i] as number), line.text.length);
              if (a < z) marks.push(Decoration.mark({ class: style }).range(line.from + a, line.from + z));
            }
          }
        }
        this.known = known;
        this.drawn = Decoration.set(marks, true);
      }

      ask() {
        if (this.asked) return;
        this.asked = true;
        load().then(
          (prism) => {
            this.prism = prism;
            if (!this.gone) this.view.dispatch({ effects: arrived.of(null) });
          },
          // Without colours it can still be written.
          () => {},
        );
      }
    },
    { decorations: (plugin) => plugin.drawn },
  );
