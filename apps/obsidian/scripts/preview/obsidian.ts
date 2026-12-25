// The little of Obsidian the plugin's pages need to be drawn in an ordinary browser.
import { micromark } from "micromark";
import { gfmTable, gfmTableHtml } from "micromark-extension-gfm-table";

export class Component {
  load(): void {}
  unload(): void {}
}
export class TFile {}
export class Notice {}
export class Menu {}
export const addIcon = () => {};
/** Every icon is a pencil here: only the button that edits a day has one on these pages. */
export function setIcon(el: HTMLElement): void {
  el.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21.2 6.8a1 1 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6L7 20.7a2 2 0 0 0 .8-.5zM15 5l4 4"/></svg>';
}
export const Keymap = { isModEvent: () => false };

/** `> [!note]- Title`: folded, as Obsidian first shows it. Its icon and colours are left out. */
function callout(quote: HTMLQuoteElement): void {
  const first = quote.querySelector("p");
  const head = /^\[!\w+\]([+-]?) *(.*)\n?/.exec(first?.textContent ?? "");
  if (!first || !head) return;
  const box = document.createElement("div");
  box.className = "callout";
  const title = document.createElement("div");
  title.className = "callout-title";
  title.textContent = `${head[2] || "Note"}${head[1] === "-" ? " ›" : ""}`;
  box.append(title);
  if (head[1] !== "-") {
    first.innerHTML = first.innerHTML.replace(/^.*\n?/, "");
    box.append(...quote.childNodes);
  }
  quote.replaceWith(box);
}

export const MarkdownRenderer = {
  async render(_app: unknown, markdown: string, el: HTMLElement): Promise<void> {
    const linked = markdown.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "[$1](#)");
    el.innerHTML = micromark(linked, { extensions: [gfmTable()], htmlExtensions: [gfmTableHtml()] });
    for (const quote of el.querySelectorAll("blockquote")) callout(quote);
  },
};
