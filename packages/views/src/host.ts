import { type ComponentType, createContext } from "react";

/** What Obsidian does for the views, which know nothing of it. */
export interface ViewHost {
  /** Draws a note's prose. */
  Markdown: ComponentType<{ value: string; className?: string }>;
  /** The start of a note's prose without its markdown, for a card. */
  words: (prose: string) => string;
  /** Says that something the person did was not saved. */
  notify: (message: string) => void;
}

export const ViewHostContext = createContext<ViewHost>({
  Markdown: ({ value }) => value,
  words: (prose) => prose,
  notify: () => undefined,
});
