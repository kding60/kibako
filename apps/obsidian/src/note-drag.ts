// Dragging an ordinary note, from any list it is in, onto where it should be kept. The browser's own way of
// dragging, since a page and the sidebar are panes of their own. With a mouse only: on a phone the sidebar lies
// over the page.
import type { TFile } from "obsidian";
import type { DragEvent } from "react";

/** Tells a note from everything else that can be dragged: its name is all that can be read on the way. */
const KIND = "application/x-kibako-note";

let dragged: TFile | null = null;
/** What the pointer is over and the note can be dropped on; the style sheet outlines it. */
let over: Element | null = null;

const markOver = (el: Element | null) => {
  if (el === over) return;
  over?.removeAttribute("data-drop");
  over = el;
  over?.setAttribute("data-drop", "");
};

const stop = () => {
  dragged = null;
  markOver(null);
};

export interface Target {
  el: Element;
  /** The folder the note goes in; "" is the top of the vault. */
  folder: string;
}

export function noteDrag({
  noteOf,
  linkTo,
  targetOf,
  drop,
}: {
  /** The note this element is the link of, when it can be moved. */
  noteOf: (el: Element) => TFile | null;
  /** What a note in the editor gets when it is dropped there. */
  linkTo: (file: TFile) => string;
  /** Where the note would go; null when it is already there, or can't be dropped here. */
  targetOf: (el: Element, file: TFile) => Target | null;
  drop: (file: TFile, folder: string) => void;
}) {
  const targetAt = (event: DragEvent) =>
    dragged && event.dataTransfer.types.includes(KIND) ? targetOf(event.target as Element, dragged) : null;
  return {
    onDragStart: (event: DragEvent<HTMLElement>) => {
      stop();
      // Selected words can be dragged too, and are text rather than an element.
      const file = (event.target as Node).nodeType === 1 ? noteOf(event.target as Element) : null;
      if (!file) return;
      dragged = file;
      const { dataTransfer: data, currentTarget: root } = event;
      // The browser has put the link's address in, which means nothing outside Kibako.
      data.clearData();
      data.setData(KIND, "");
      data.setData("text/plain", linkTo(file));
      data.effectAllowed = "copyMove";
      const label = root.ownerDocument.createElement("div");
      label.className = "kibako-dragged";
      label.textContent = file.basename;
      root.append(label);
      data.setDragImage(label, -12, -8);
      // The browser takes its picture right after this.
      root.ownerDocument.defaultView?.setTimeout(() => label.remove());
    },
    onDragOver: (event: DragEvent) => {
      const target = targetAt(event);
      markOver(target?.el ?? null);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) markOver(null);
    },
    onDrop: (event: DragEvent) => {
      const target = targetAt(event);
      const file = dragged;
      stop();
      if (!target || !file) return;
      event.preventDefault();
      event.stopPropagation();
      drop(file, target.folder);
    },
    onDragEnd: stop,
  };
}
