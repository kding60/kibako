// The little of Obsidian the plugin's pages need to be drawn in an ordinary browser.
import { icons } from "lucide-react";
import { micromark } from "micromark";
import { gfmTable, gfmTableHtml } from "micromark-extension-gfm-table";
import Prism from "prismjs";
import "prismjs/components/prism-python.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export class Component {
  load(): void {}
  unload(): void {}
}
export class ItemView {}
export class TFile {}
export class Notice {}
export class Menu {}
export const addIcon = () => {};
/** Obsidian's icons are Lucide's, by the same names. */
export function setIcon(el: HTMLElement, name: string): void {
  const icon = icons[name.replace(/(?:^|-)(\w)/g, (_, c: string) => c.toUpperCase()) as keyof typeof icons];
  el.innerHTML = icon ? renderToStaticMarkup(createElement(icon, { strokeWidth: 1.75 })) : "";
}
export const Keymap = { isModEvent: () => false };
export const Platform = { isMobile: false };

/** Obsidian's has every language; the made-up notes need one that is not in the usual ones. */
export const loadPrism = async () => Prism;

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
    for (const code of el.querySelectorAll("code[class*=language-]")) {
      Prism.highlightElement(code);
      code.parentElement?.removeAttribute("tabindex");
    }
  },
};
