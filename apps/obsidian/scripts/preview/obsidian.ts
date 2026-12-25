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
