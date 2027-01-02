import { type ComponentType, createContext, type RefObject } from "react";

/** An editor of a few lines of a note's own markdown, in place of what they look like. */
export interface EditorProps {
  value: string;
  /** Where the caret goes; null: the end. */
  at: number | null;
  /** What a new line of a list starts with. */
  item?: string;
  /** The block it stands for. */
  look: string;
  label: string;
  /** Set by the editor: brings the person back into it. */
  focus: RefObject<(() => void) | null>;
  /** For a picture that is pasted or dropped in; the link to it. */
  attach: (file: File) => Promise<{ ok: true; link: string } | { ok: false; message: string }>;
  onChange: (words: string) => void;
  /** The focus went elsewhere, or the person is done. */
  onLeave: () => void;
  /** The focus is in something that belongs beside the note, such as a chat about it, or is back from there. */
  onBeside?: (isBeside: boolean) => void;
}

/** A part of a line of code in one colour, by its class; one inside another comes after it. */
export type ColourRun = readonly [from: number, to: number, style: string];

/** What Obsidian does for the views, which know nothing of it. */
export interface ViewHost {
  /** Draws a note's prose. */
  Markdown: ComponentType<{ value: string; className?: string }>;
  /** The start of a note's prose without its markdown, for a card. */
  words: (prose: string) => string;
  /** Says that something the person did was not saved. */
  notify: (message: string) => void;
  /** The colours of code, line by line. */
  colours?: (code: string, language: string) => Promise<ColourRun[][]>;
  /** Without it a note's words can only be read. */
  Editor?: ComponentType<EditorProps>;
}

export const ViewHostContext = createContext<ViewHost>({
  Markdown: ({ value }) => value,
  words: (prose) => prose,
  notify: () => undefined,
});
