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
export class TFolder {}
export class Notice {
  /** For a test to read. */
  static said: unknown[] = [];
  constructor(words: unknown) {
    Notice.said.push(words);
  }
}
/** Each choice as a button, so that a test can press it. */
export class Menu {
  /** Obsidian shows it once everyone has added to it. */
  static forEvent(event: MouseEvent): Menu {
    const menu = new Menu();
    event.preventDefault();
    queueMicrotask(() => menu.showAtPosition({}));
    return menu;
  }
  private items: { title: string; checked: boolean; pick: () => void }[] = [];
  addItem(fill: (item: object) => void): this {
    const made = { title: "", checked: false, pick: () => {} };
    const item = {
      setTitle: (title: string) => Object.assign(made, { title }) && item,
      setIcon: () => item,
      setSection: () => item,
      setChecked: (checked: boolean) => Object.assign(made, { checked }) && item,
      onClick: (pick: () => void) => Object.assign(made, { pick }) && item,
    };
    fill(item);
    this.items.push(made);
    return this;
  }
  setUseNativeMenu(): this {
    return this;
  }
  addSeparator(): this {
    return this;
  }
  showAtPosition(_at: object, within: Document = document): void {
    const menu = within.createElement("div");
    for (const { title, checked, pick } of this.items) {
      const button = within.createElement("button");
      button.setAttribute("role", "menuitemradio");
      button.setAttribute("aria-checked", String(checked));
      button.textContent = title;
      button.onclick = () => {
        menu.remove();
        pick();
      };
      menu.append(button);
    }
    within.body.append(menu);
  }
}
export const addIcon = () => {};
/** Those that Lucide calls something else now. */
const RENAMED: Record<string, string> = {
  history: "rotate-ccw-clock",
  "trash-2": "trash",
  "wrap-text": "text-wrap",
};
/** Obsidian's icons are Lucide's, by the same names. */
export function setIcon(el: HTMLElement, name: string): void {
  const icon =
    icons[
      (RENAMED[name] ?? name).replace(/(?:^|-)(\w)/g, (_, c: string) => c.toUpperCase()) as keyof typeof icons
    ];
  el.innerHTML = icon ? renderToStaticMarkup(createElement(icon, { strokeWidth: 1.75 })) : "";
}
export const Keymap = { isModEvent: () => false };
export const Platform = { isMobile: false };

/** Obsidian's has every language; the made-up notes need one that is not in the usual ones. */
export const loadPrism = async () => Prism;

/** `> [!note]- Title`, which opens and closes as Obsidian's does. Its icon and colours are left out. */
function callout(quote: HTMLQuoteElement): void {
  const first = quote.querySelector("p");
  const head = /^\[!(\w+)\]([+-]?) *(.*)\n?/.exec(first?.textContent ?? "");
  if (!first || !head) return;
  const [, kind = "", fold, words] = head;
  const box = document.createElement("div");
  box.className = "callout";
  const title = document.createElement("div");
  title.className = "callout-title";
  title.textContent = words || kind.charAt(0).toUpperCase() + kind.slice(1);
  const content = document.createElement("div");
  content.className = "callout-content";
  first.innerHTML = first.innerHTML.replace(/^.*\n?/, "");
  if (first.innerHTML === "") first.remove();
  content.append(...quote.childNodes);
  box.append(title, content);
  if (fold) {
    const show = (isClosed: boolean) => {
      box.classList.toggle("is-collapsed", isClosed);
      content.style.display = isClosed ? "none" : "";
    };
    box.classList.add("is-collapsible");
    title.addEventListener("click", () => setTimeout(() => show(!box.classList.contains("is-collapsed"))));
    show(fold === "-");
  }
  quote.replaceWith(box);
}

export const MarkdownRenderer = {
  async render(_app: unknown, markdown: string, el: HTMLElement): Promise<void> {
    const linked = markdown.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "[$1](#)");
    // Obsidian draws tags too, as those around what a suggestion changes.
    el.innerHTML = micromark(linked, {
      allowDangerousHtml: true,
      extensions: [gfmTable()],
      htmlExtensions: [gfmTableHtml()],
    });
    for (const quote of el.querySelectorAll("blockquote")) callout(quote);
    for (const code of el.querySelectorAll("code[class*=language-]")) {
      Prism.highlightElement(code);
      code.parentElement?.removeAttribute("tabindex");
    }
  },
};

export const normalizePath = (path: string): string => path;
/** The store asks for the day of a daily note with it, which nothing that is drawn here does. */
export const moment = () => ({ isValid: () => false });
