import { ItemView, type Menu, type WorkspaceLeaf } from "obsidian";
import type { ReactNode } from "react";
import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { Redraw } from "./redraw.ts";
import { type Host, Root } from "./ui.tsx";

/** A pane of the plugin's own that is not about one file. */
export abstract class ReactView extends ItemView {
  private root: ReactRoot | null = null;
  readonly redraw = new Redraw();

  constructor(
    leaf: WorkspaceLeaf,
    private host: () => Host,
  ) {
    super(leaf);
  }

  protected abstract draw(host: Host): ReactNode | Promise<ReactNode>;

  /** There is no file to rename or delete here, and Obsidian opens no menu that is empty. */
  override onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (source !== "more-options") return;
    menu.addItem((item) =>
      item
        .setTitle("Kibako settings")
        .setIcon("settings")
        .onClick(() => this.host().openSettings()),
    );
  }

  protected override async onOpen(): Promise<void> {
    this.contentEl.addClass("kibako-pane");
    this.root = createRoot(this.contentEl);
    await this.refresh();
  }

  protected override async onClose(): Promise<void> {
    this.redraw.stop();
    this.root?.unmount();
    this.root = null;
  }

  async refresh(): Promise<void> {
    const host = this.host();
    const newest = host.store.ready ? this.redraw.start(this.contentEl) : null;
    if (!newest) return;
    const content = await this.draw(host);
    if (!newest()) return;
    this.root?.render(
      <Root host={host} path="">
        {content}
      </Root>,
    );
  }
}
