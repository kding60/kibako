import { type ComponentType, createContext } from "react";

/** What the place drawing the views does its own way: Obsidian, or a page of the public site. */
export interface ViewHost {
  /** Draws a note's prose. */
  Markdown: ComponentType<{ value: string; className?: string }>;
  /** Says that something the person did was not saved. */
  notify: (message: string) => void;
}

export const ViewHostContext = createContext<ViewHost>({
  Markdown: ({ value }) => value,
  notify: () => undefined,
});
