import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { SidebarTop } from "./sidebar-view.tsx";
import { type Host, Root } from "./ui.tsx";

/** The Kibako sidebar's first row above Obsidian's folders too, so that only what is below it changes. */
export class FolderTops {
  private tops = new Map<HTMLElement, { el: HTMLElement; root: ReactRoot }>();

  /** Draws it above each of these folder lists, all there are: on a phone one leaves the page and comes back. */
  draw(lists: HTMLElement[], host: Host): void {
    for (const list of this.tops.keys()) if (!lists.includes(list)) this.take(list);
    for (const list of lists) {
      let top = this.tops.get(list);
      if (!top) {
        // Above the list's own row of buttons.
        const below = list.querySelector(":scope > .nav-header");
        if (!below) continue;
        const el = createDiv("kibako-top");
        below.before(el);
        top = { el, root: createRoot(el) };
        this.tops.set(list, top);
      }
      top.root.render(
        <Root host={host} path="">
          <SidebarTop host={host} shown="folders" />
        </Root>,
      );
    }
  }

  remove(): void {
    for (const list of this.tops.keys()) this.take(list);
  }

  private take(list: HTMLElement): void {
    const top = this.tops.get(list);
    top?.root.unmount();
    top?.el.remove();
    this.tops.delete(list);
  }
}
