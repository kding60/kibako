import { type App, Component, MarkdownRenderer } from "obsidian";
import { useContext, useEffect, useRef } from "react";
import { addCodeBars } from "./code-bar.ts";
import { NoteContext } from "./context.ts";

/** Draws markdown the way Obsidian does. `remove` lets go of what other plugins and embeds put there. */
export function drawMarkdown(app: App, words: string, into: HTMLElement, path: string) {
  const owner = new Component();
  owner.load();
  const done = MarkdownRenderer.render(app, words, into, path, owner).then(() => addCodeBars(app, into));
  return { done, remove: () => owner.unload() };
}

/** Prose is drawn by Obsidian itself, so links, embeds, tables and other plugins' blocks work as in a note. */
export function Markdown({ value, className }: { value: string; className?: string }) {
  const host = useContext(NoteContext);
  const ref = useRef<HTMLDivElement>(null);
  const app = host?.app;
  const path = host?.path ?? "";
  useEffect(() => {
    const el = ref.current;
    if (!el || !app) return;
    el.replaceChildren();
    return drawMarkdown(app, value.trim(), el, path).remove;
  }, [app, path, value]);
  return <div ref={ref} className={["prose-note markdown-rendered", className].filter(Boolean).join(" ")} />;
}
