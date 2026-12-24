import type { App } from "obsidian";
import { createContext } from "react";

/** The note being drawn: Obsidian resolves its links and embeds from this path. */
export const NoteContext = createContext<{ app: App; path: string } | null>(null);
