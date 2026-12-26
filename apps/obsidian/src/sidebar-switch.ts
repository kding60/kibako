import { setIcon } from "obsidian";
import { KIBAKO_ICON } from "./icon.tsx";

export type SidebarKind = "kibako" | "folders";

/** Marks the button that leads to the other sidebar, in both of them. */
export const SWITCH = "kibako-switch";

/** The way back, last in the folder list's own row of buttons. The Kibako sidebar draws its own. */
export function addKibakoButton(folders: HTMLElement, show: () => void): void {
  const row = folders.querySelector(".nav-header .nav-buttons-container");
  if (!row || row.querySelector(`.${SWITCH}`)) return;
  const el = row.createEl("button", {
    cls: `clickable-icon nav-action-button ${SWITCH}`,
    attr: { type: "button", "aria-label": "Show Kibako" },
  });
  setIcon(el, KIBAKO_ICON);
  el.addEventListener("click", show);
}

/** The button pressed went out of sight with its sidebar: on to the one that leads back. */
export function focusSwitch(view: HTMLElement): void {
  view.querySelector<HTMLElement>(`.${SWITCH}`)?.focus();
}
