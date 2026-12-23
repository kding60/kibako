import { ItemView, type WorkspaceLeaf } from "obsidian";
import type { ReactNode } from "react";
import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { type Host, Root } from "./ui.tsx";

/** A pane of the plugin's own that is not about one file. */
export abstract class ReactView extends ItemView {
  private root: ReactRoot | null = null;
  private latest = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private host: () => Host,
  ) {
    super(leaf);
  }

  protected abstract draw(host: Host): ReactNode | Promise<ReactNode>;

  protected override async onOpen(): Promise<void> {
    this.contentEl.addClass("kibako-pane");
    this.root = createRoot(this.contentEl);
    await this.refresh();
  }

  protected override async onClose(): Promise<void> {
    this.root?.unmount();
    this.root = null;
  }

  async refresh(): Promise<void> {
    this.latest += 1;
    const run = this.latest;
    const host = this.host();
    const content = await this.draw(host);
    // A newer state is already being drawn.
    if (run !== this.latest) return;
    this.root?.render(
      <Root host={host} path="">
        {content}
      </Root>,
    );
  }
}
