import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { SidebarTop } from "./sidebar-view.tsx";
import { type Host, Root } from "./ui.tsx";

/** The Kibako sidebar's first row above Obsidian's folders too, so that only what is below it changes. */
export class FolderTops {
  private roots = new Map<HTMLElement, ReactRoot>();

  /** Draws it above each of these folder lists, and lets go of those that are closed. */
  draw(lists: HTMLElement[], host: Host): void {
    for (const [el, root] of this.roots) {
      if (el.isConnected) continue;
      root.unmount();
      this.roots.delete(el);
    }
    for (const list of lists) {
      let el = list.querySelector<HTMLElement>(":scope > .kibako-top");
      if (!el) {
        // Above the list's own row of buttons.
        const below = list.querySelector(":scope > .nav-header");
        if (!below) continue;
        el = createDiv("kibako-top");
        below.before(el);
        this.roots.set(el, createRoot(el));
      }
      this.roots.get(el)?.render(
        <Root host={host} path="">
          <SidebarTop host={host} shown="folders" />
        </Root>,
      );
    }
  }

  remove(): void {
    for (const [el, root] of this.roots) {
      root.unmount();
      el.remove();
    }
    this.roots.clear();
  }
}
