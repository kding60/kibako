import type { VaultType } from "@core/vault";
import { BasesView, type QueryController } from "obsidian";
import { createRoot, type Root as ReactRoot } from "react-dom/client";
import type { LoadedNote } from "./store.ts";
import { type CardGroup, Collection, type Host, Root } from "./ui.tsx";

export const CARDS_VIEW = "kibako-cards";

/** The card grid as a view of an Obsidian base: the base filters, sorts and groups; this draws. */
export class KibakoCardsView extends BasesView {
  readonly type = CARDS_VIEW;
  private root: ReactRoot;
  private latest = 0;

  constructor(
    controller: QueryController,
    private parent: HTMLElement,
    private host: () => Host,
    /** The type whose own base this element belongs to, when it is one in a tab. */
    private ownType: (el: HTMLElement) => VaultType | null,
    private onGone: (view: KibakoCardsView) => void,
  ) {
    super(controller);
    this.root = createRoot(parent.createDiv("kibako-pane"));
  }

  override onunload(): void {
    this.onGone(this);
    this.root.unmount();
  }

  onDataUpdated(): void {
    void this.refresh();
  }

  async refresh(): Promise<void> {
    this.latest += 1;
    const run = this.latest;
    const host = this.host();
    let skipped = 0;
    const groups: CardGroup[] = [];
    for (const group of this.data?.groupedData ?? []) {
      const read = await Promise.all(group.entries.map((entry) => host.store.read(entry.file)));
      const notes = read.filter((n): n is LoadedNote => n !== null && n.type !== null);
      skipped += read.length - notes.length;
      groups.push({ heading: group.hasKey() ? String(group.key) : null, notes });
    }
    // A newer query result is already being drawn.
    if (run !== this.latest) return;
    this.root.render(
      <Root host={host} path="">
        <Collection host={host} groups={groups} skipped={skipped} own={this.ownType(this.parent)} />
      </Root>,
    );
  }
}
