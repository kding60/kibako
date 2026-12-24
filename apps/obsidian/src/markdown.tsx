import { Component, MarkdownRenderer } from "obsidian";
import { useContext, useEffect, useRef } from "react";
import { NoteContext } from "./context.ts";

/** Prose is drawn by Obsidian itself, so links, embeds, tables and other plugins' blocks work as in a note. */
export function Markdown({ value, className }: { value: string; className?: string }) {
  const host = useContext(NoteContext);
  const ref = useRef<HTMLDivElement>(null);
  const app = host?.app;
  const path = host?.path ?? "";
  useEffect(() => {
    const el = ref.current;
    if (!el || !app) return;
    const owner = new Component();
    owner.load();
    el.replaceChildren();
    void MarkdownRenderer.render(app, value.trim(), el, path, owner);
    return () => owner.unload();
  }, [app, path, value]);
  return <div ref={ref} className={["prose-note markdown-rendered", className].filter(Boolean).join(" ")} />;
}
