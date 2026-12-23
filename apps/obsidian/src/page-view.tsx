import { FileView, type TFile, type WorkspaceLeaf } from "obsidian";
import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { BrokenType, type Host, NotePage, Root } from "./ui.tsx";

export const PAGE_VIEW = "kibako-page";

/** A note's page in place of its markdown. The file stays the same, so backlinks and history work. */
export class PageView extends FileView {
  private root: ReactRoot | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private host: () => Host,
  ) {
    super(leaf);
    this.addAction("pencil", "Edit note", () => {
      if (this.file) this.host().openMarkdown(this.file.path);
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

  protected override async onOpen(): Promise<void> {
    this.contentEl.addClass("kibako-pane");
    this.root = createRoot(this.contentEl);
  }

  protected override async onClose(): Promise<void> {
    this.root?.unmount();
    this.root = null;
  }

  override async onLoadFile(file: TFile): Promise<void> {
    await super.onLoadFile(file);
    await this.refresh();
  }

  async refresh(): Promise<void> {
    const file = this.file;
    if (!file) return;
    const host = this.host();
    const note = await host.store.read(file);
    // Another note may have been opened here while this one was read.
    if (this.file !== file || !this.root) return;
    if (note === null) return host.openMarkdown(file.path);
    this.root.render(
      <Root host={host} path={file.path}>
        {note.type === null ? (
          <BrokenType typeId={note.typeId} problems={note.problems} />
        ) : (
          <NotePage key={file.path} host={host} note={note} />
        )}
      </Root>,
    );
  }
}
