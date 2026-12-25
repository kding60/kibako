import { buttonClass, EmptyState, PageHeader, RelativeTime } from "@core/views";
import { cn } from "cn";
import type { TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { type ReactNode, useEffect, useRef } from "react";
import { ROW, Section } from "./home.tsx";
import { byFolder, type Folder, topFolder } from "./other-notes.ts";
import { ReactView } from "./react-view.tsx";
import { fileHref, type Host, OTHER_HREF } from "./ui.tsx";

export const OTHER_VIEW = "kibako-other";
/** Of each folder, until the person asks for the rest: a daily-notes folder can hold years. */
const SHOWN = 8;

interface Row {
  file: TFile;
  line: string;
}

/** The notes that are in no collection, by folder: all of them, or those of one folder. */
export class OtherView extends ReactView {
  override navigation = true;
  /** A folder at the top of the vault, or "" for every note. */
  folder = "";
  /** Draws the sidebar's highlight again too: going Back between folders is not an event of Obsidian's. */
  private moved: () => Promise<void>;
  private opened = new Set<string>();

  constructor(leaf: WorkspaceLeaf, host: () => Host, moved: () => Promise<void>) {
    super(leaf, host);
    this.moved = moved;
  }

  getViewType(): string {
    return OTHER_VIEW;
  }

  getDisplayText(): string {
    return this.folder || "Other notes";
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), folder: this.folder };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const folder = (state as { folder?: unknown } | null)?.folder;
    const next = typeof folder === "string" ? folder : "";
    // So that Back returns to the folder the person came from.
    if (next !== this.folder) result.history = true;
    this.folder = next;
    await super.setState(state, result);
    // Obsidian wrote the bar above the page before it knew the folder.
    this.containerEl.querySelector(".view-header-title")?.setText(this.getDisplayText());
    await this.moved();
  }

  override getIcon(): string {
    return this.folder ? "folder" : "files";
  }

  protected async draw(host: Host): Promise<ReactNode> {
    const { folder: only } = this;
    const files = host.store.otherNotes().filter((f) => only === "" || topFolder(f.path) === only);
    /** Null for the notes right in the folder this page is named after. */
    const headingOf = (path: string) => {
      if (path === "") return "Not in a folder";
      if (path === only) return null;
      return path.slice(only === "" ? 0 : only.length + 1).replaceAll("/", " / ");
    };
    const folders = await Promise.all(
      byFolder(files).map(async (folder) => ({
        folder,
        rows: await Promise.all(
          (this.opened.has(folder.path) ? folder.files : folder.files.slice(0, SHOWN)).map(
            async (file): Promise<Row> => ({ file, line: await host.store.lineOf(file) }),
          ),
        ),
      })),
    );
    return (
      <div className="mx-auto max-w-[56rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
        <PageHeader
          title={only || "Other notes"}
          back={
            only ? (
              <a href={OTHER_HREF} className="link">
                Other notes
              </a>
            ) : undefined
          }
          description={
            only
              ? undefined
              : host.store.days().length > 0
                ? "Everything in this vault that isn’t in a collection or the journal."
                : "Everything in this vault that isn’t in a collection."
          }
        />
        {files.length === 0 ? (
          <EmptyState title={only ? "Nothing in this folder now" : "No other notes"} illustration="caught-up">
            Notes you write without a type show up here, by folder.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-10">
            {folders.map(({ folder, rows }) => (
              <FolderRows
                key={folder.path}
                host={host}
                folder={folder}
                rows={rows}
                heading={headingOf(folder.path)}
                showAll={() => {
                  this.opened.add(folder.path);
                  void this.refresh();
                }}
              />
            ))}
            <p className="text-muted-foreground text-sm">
              {only ? "Don’t want this folder here?" : "Don’t want a folder here?"}{" "}
              <button type="button" className="link" onClick={host.openSettings}>
                Hide it in settings
              </button>
            </p>
          </div>
        )}
      </div>
    );
  }
}

function FolderRows({
  host,
  folder,
  rows,
  heading,
  showAll,
}: {
  host: Host;
  folder: Folder<TFile>;
  rows: Row[];
  heading: string | null;
  showAll: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shownBefore = useRef<number | null>(null);
  // "Show all" is gone once pressed: the first note it brought takes the keyboard.
  useEffect(() => {
    if (shownBefore.current === null || rows.length <= shownBefore.current) return;
    box.current?.querySelectorAll<HTMLElement>("li > a")[shownBefore.current]?.focus();
    shownBefore.current = null;
  }, [rows.length]);
  return (
    <div ref={box}>
      <Section title={heading ?? folder.path} bare={heading === null}>
        {rows.map(({ file, line }) => (
          <li key={file.path} className="relative border-rule border-b">
            <a href={fileHref(file)} className={cn(ROW, "py-2.5")}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{file.basename}</span>
                {line ? <span className="block truncate text-muted-foreground text-sm">{line}</span> : null}
              </span>
              <RelativeTime
                value={new Date(file.stat.mtime)}
                className="kibako-when tabular w-24 shrink-0 whitespace-nowrap text-right text-muted-foreground text-xs"
              />
            </a>
            {/* Beside the link, not in it: the date gives way to this under the pointer. */}
            {host.store.types.size > 0 ? (
              <span className="kibako-turn pointer-events-none absolute inset-y-0 right-0 flex items-center">
                <button
                  type="button"
                  aria-label={`Turn ${file.basename} into…`}
                  onClick={() => host.turnInto(file)}
                  className={cn(buttonClass.outline, "pointer-events-auto")}
                >
                  Turn into…
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </Section>
      {rows.length < folder.files.length ? (
        <button
          type="button"
          className="link mt-3 text-sm"
          onClick={() => {
            shownBefore.current = rows.length;
            showAll();
          }}
        >
          Show all {folder.files.length}
        </button>
      ) : null}
    </div>
  );
}
