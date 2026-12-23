// Prose is drawn by Obsidian itself, so links, embeds, tables and other plugins' blocks work as in a note.
import { Component, MarkdownRenderer } from "obsidian";
import { useContext, useEffect, useRef } from "react";
import { NoteContext } from "../context.ts";

export function MarkdownField({ value, className }: { value: unknown; className?: string }) {
  const host = useContext(NoteContext);
  const ref = useRef<HTMLDivElement>(null);
  const text = typeof value === "string" ? value.trim() : "";
  useEffect(() => {
    const el = ref.current;
    if (!el || !host || text === "") return;
    const owner = new Component();
    owner.load();
    el.replaceChildren();
    void MarkdownRenderer.render(host.app, text, el, host.path, owner);
    return () => owner.unload();
  }, [host, text]);
  if (text === "") return null;
  return <div ref={ref} className={["prose-note markdown-rendered", className].filter(Boolean).join(" ")} />;
}
