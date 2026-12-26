import type { App } from "obsidian";
import { createContext } from "react";
import type { Offered } from "./section-editor.ts";

/** The note being drawn: Obsidian resolves its links and embeds from this path. */
export const NoteContext = createContext<{
  app: App;
  path: string;
  /** What a link that is being typed in this note could be to. */
  offer?: (before: string, path: string) => Offered | null;
} | null>(null);
