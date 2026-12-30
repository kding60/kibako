import type { EditorView } from "@codemirror/view";
import type { EditorProps } from "@core/views";
import { loadPrism } from "obsidian";
import { useContext, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { codeBar } from "./code-bar.ts";
import { NoteContext } from "./context.ts";
import { carryFolds } from "./folds.ts";
import { drawMarkdown } from "./markdown.tsx";
import { sectionEditor } from "./section-editor.ts";

/** A few lines of a note to write in, where the page shows them. */
export function Editor({
  value,
  at,
  item,
  look,
  label,
  focus,
  attach,
  onChange,
  onLeave,
  onBeside,
}: EditorProps) {
  const note = useContext(NoteContext);
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  // What it does is read when it happens, and it starts only once.
  const now = useRef({ attach, onChange, onLeave, onBeside, note });
  now.current = { attach, onChange, onLeave, onBeside, note };
  const first = useRef({ value, at, item, look, label });
  useLayoutEffect(() => {
    if (!box.current) return;
    const made = sectionEditor({
      ...first.current,
      parent: box.current,
      offer: (before) => now.current.note?.offer?.(before, now.current.note.path) ?? null,
      prism: loadPrism,
      bar: (doc, code) =>
        now.current.note ? codeBar(now.current.note.app, doc, code) : doc.createElement("span"),
      draw: (words, into) => {
        const { note } = now.current;
        if (note) return drawMarkdown(note.app, words, into, note.path);
        into.textContent = words;
        return { done: Promise.resolve(), remove: () => {} };
      },
      onCallout: (was, is) => carryFolds(now.current.note?.path ?? "", was, is),
      attach: (file) => now.current.attach(file),
      onChange: (words) => now.current.onChange(words),
      onLeave: () => now.current.onLeave(),
      onBeside: (is) => now.current.onBeside?.(is),
    });
    view.current = made;
    return () => made.destroy();
  }, []);
  useImperativeHandle(focus, () => () => view.current?.focus(), []);
  return <div ref={box} />;
}
