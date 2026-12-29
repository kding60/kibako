// The two buttons of a block of code: wrap its long lines, and copy it.
import { buttonClass } from "@core/views";
import { cn } from "cn";
import { type App, Notice, setIcon } from "obsidian";
import { paneOf } from "./pane.ts";

/** Kept on this device and not in the settings, which can sync: a phone has less room for a line than a desk. */
const WRAP = "kibako-wrap-code";
const isWrapped = (app: App) => app.loadLocalStorage(WRAP) === "yes";

/** Every window with a pane of this vault in it. */
function windowsOf(app: App): Set<Document> {
  const all = new Set([document]);
  app.workspace.iterateAllLeaves(({ view }) => all.add(view.containerEl.ownerDocument));
  return all;
}

/** All code at once: lines that wrap in one block and run on in the next would look like a mistake. */
function wrap(app: App, isOn: boolean): void {
  app.saveLocalStorage(WRAP, isOn ? "yes" : null);
  for (const doc of windowsOf(app)) {
    doc.body.classList.toggle(WRAP, isOn);
    for (const button of doc.querySelectorAll("[data-wrap-code]"))
      button.setAttribute("aria-pressed", String(isOn));
  }
}

export function clearWrap(app: App): void {
  for (const doc of windowsOf(app)) doc.body.classList.remove(WRAP);
}

export function codeBar(app: App, doc: Document, code: () => string): HTMLElement {
  const bar = doc.createElement("span");
  bar.className = "kibako-code-bar";
  // Pressed while the code is written in, they leave the caret where it is.
  bar.addEventListener("mousedown", (event) => event.preventDefault());
  const add = (icon: string, label: string, press: (button: HTMLElement) => void) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = cn(buttonClass.quiet, "px-2 aria-pressed:text-primary");
    button.setAttribute("aria-label", label);
    setIcon(button, icon);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      press(button);
    });
    bar.append(button);
    return button;
  };
  const isOn = isWrapped(app);
  doc.body.classList.toggle(WRAP, isOn);
  const toggle = add("wrap-text", "Wrap long lines", (button) => {
    const { top } = button.getBoundingClientRect();
    wrap(app, !isWrapped(app));
    // Code above it has another height now; what was pressed stays under the pointer.
    const pane = paneOf(button);
    if (pane) pane.scrollTop += button.getBoundingClientRect().top - top;
  });
  toggle.dataset.wrapCode = "";
  toggle.setAttribute("aria-pressed", String(isOn));
  let over: ReturnType<typeof setTimeout> | undefined;
  add("copy", "Copy the code", (button) => {
    const say = (icon: string, label: string) => {
      setIcon(button, icon);
      button.setAttribute("aria-label", label);
    };
    // The window this is in: another one may not write there.
    const { defaultView } = button.ownerDocument;
    void defaultView?.navigator.clipboard.writeText(code()).then(
      () => {
        say("check", "Copied");
        clearTimeout(over);
        over = setTimeout(() => say("copy", "Copy the code"), 1500);
      },
      () => new Notice("The code could not be copied"),
    );
  });
  return bar;
}

/** On the code Obsidian drew, in place of its own button, which only copies. */
export function addCodeBars(app: App, drawn: HTMLElement): void {
  for (const code of drawn.querySelectorAll("pre > code")) {
    const pre = code.parentElement as HTMLElement;
    if (pre.querySelector(".kibako-code-bar")) continue;
    const words = (code.textContent ?? "").replace(/\n$/, "");
    pre.querySelector(".copy-code-button")?.remove();
    pre.append(codeBar(app, pre.ownerDocument, () => words));
  }
}
