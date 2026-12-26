import { isArchived } from "@core/vault/view";
import { FileView, type Menu, setIcon, setTooltip, type TFile, type WorkspaceLeaf } from "obsidian";
import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { InJournal, LinkedFrom } from "./linked-from.tsx";
import { Redraw } from "./redraw.ts";
import { BrokenType, type Host, NotePage, Root } from "./ui.tsx";

export const PAGE_VIEW = "kibako-page";
const LINKED_SHOWN = 10;
const DAYS_SHOWN = 5;

/** The same for a file that is renamed: what is being written on its page stays. */
const keys = new WeakMap<TFile, number>();
let made = 0;
function keyOf(file: TFile): number {
  const key = keys.get(file) ?? ++made;
  keys.set(file, key);
  return key;
}

/** A note's page in place of its markdown. The file stays the same, so backlinks and history work. */
export class PageView extends FileView {
  private root: ReactRoot | null = null;
  redraw = new Redraw();
  private linkedShown = LINKED_SHOWN;
  private daysShown = DAYS_SHOWN;
  private archiveButton: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private host: () => Host,
  ) {
    super(leaf);
    this.addAction("pencil", "Edit note", () => this.edit());
    this.archiveButton = this.addAction("archive", "Archive", () => {
      if (this.file) this.host().archive(this.file, !this.host().store.isArchived(this.file));
    });
  }

  getViewType(): string {
    return PAGE_VIEW;
  }

  override getIcon(): string {
    return "book-open-text";
  }

  /** Only the plugin opens this view; it never claims a file extension. */
  override canAcceptExtension(): boolean {
    return false;
  }

  /** Obsidian fills the menu of a file only for views it edits files in: rename, move, delete and the rest. */
  override onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (this.file) this.app.workspace.trigger("file-menu", menu, this.file, source, this.leaf);
  }

  protected override async onOpen(): Promise<void> {
    this.contentEl.addClass("kibako-pane");
    this.root = createRoot(this.contentEl);
  }

  protected override async onClose(): Promise<void> {
    this.redraw.stop();
    this.root?.unmount();
    this.root = null;
  }

  override async onLoadFile(file: TFile): Promise<void> {
    await super.onLoadFile(file);
    // Another note: whatever this pane showed before is no reason to wait.
    this.redraw.stop();
    this.redraw = new Redraw();
    this.linkedShown = LINKED_SHOWN;
    this.daysShown = DAYS_SHOWN;
    await this.refresh();
  }

  /** This pane becomes the note's markdown, not another one that shows the same note. */
  private edit(line?: number): void {
    if (this.file) this.host().openMarkdown(this.leaf, this.file.path, line);
  }

  private showAllLinked(): void {
    this.linkedShown = Number.POSITIVE_INFINITY;
    void this.refresh();
  }

  private showAllDays(): void {
    this.daysShown = Number.POSITIVE_INFINITY;
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const file = this.file;
    if (!file) return;
    const host = this.host();
    const newest = host.store.ready ? this.redraw.start(this.contentEl) : null;
    if (!newest) return;
    const [note, linked, days] = await Promise.all([
      host.store.read(file),
      host.store.linkedTo(file, this.linkedShown),
      host.store.daysLinkingTo(file, this.daysShown),
    ]);
    // Another note may have been opened here while this one was read.
    if (!newest() || this.file !== file || !this.root) return;
    // No longer of any type. The person may be working in another pane, so this one stays where it is.
    if (note === null) return host.openMarkdown(this.leaf, file.path, undefined, true);
    const archived = note.type !== null && isArchived(note.record);
    setIcon(this.archiveButton, archived ? "archive-restore" : "archive");
    setTooltip(this.archiveButton, archived ? "Unarchive" : "Archive");
    this.archiveButton.toggle(note.type !== null);
    this.root.render(
      <Root host={host} path={file.path}>
        {note.type === null ? (
          <BrokenType typeId={note.typeId} problems={note.problems} />
        ) : (
          <NotePage key={keyOf(file)} host={host} note={note} edit={(line) => this.edit(line)}>
            <LinkedFrom host={host} {...linked} showAll={() => this.showAllLinked()} />
            <InJournal {...days} showAll={() => this.showAllDays()} />
          </NotePage>
        )}
      </Root>,
    );
  }
}
