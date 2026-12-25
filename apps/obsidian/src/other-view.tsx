import { buttonClass, EmptyState, PageHeader, RelativeTime } from "@core/views";
import { cn } from "cn";
import type { TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { type ReactNode, useEffect, useRef } from "react";
import { categoryOf, isCategory } from "./categories.ts";
import { ROW, Section } from "./home.tsx";
import { byFolder, type Folder, topFolder } from "./other-notes.ts";
import { ReactView } from "./react-view.tsx";
import type { Store } from "./store.ts";
import { categoryHref, fileHref, type Host, OTHER_HREF } from "./ui.tsx";

export const OTHER_VIEW = "kibako-other";
/** Of each folder, until the person asks for the rest: a daily-notes folder can hold years. */
export const SHOWN = 8;
/** The same on a category's own page of notes, which "All 12 notes" leads to. */
const SHOWN_OF_CATEGORY = 50;

interface Row {
  file: TFile;
  line: string;
}

export const rowsOf = (store: Store, files: readonly TFile[]): Promise<Row[]> =>
  Promise.all(files.map(async (file) => ({ file, line: await store.lineOf(file) })));

/** The notes that are in no collection, by folder: those in no category, or of one folder or one category. */
export class OtherView extends ReactView {
  override navigation = true;
  /** A folder at the top of the vault, or "" for every note. */
  folder = "";
  /** The category whose notes these are, or "". */
  category = "";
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
    return this.category ? `${this.category} notes` : this.folder || "Other notes";
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), folder: this.folder, category: this.category };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const { folder, category } = (state ?? {}) as { folder?: unknown; category?: unknown };
    const nextFolder = typeof folder === "string" ? folder : "";
    const nextCategory = typeof category === "string" ? category : "";
    // So that Back returns to the notes the person came from.
    if (nextFolder !== this.folder || nextCategory !== this.category) result.history = true;
    this.folder = nextFolder;
    this.category = nextCategory;
    await super.setState(state, result);
    // Obsidian wrote the bar above the page before it knew which notes these are.
    this.containerEl.querySelector(".view-header-title")?.setText(this.getDisplayText());
    await this.moved();
  }

  override getIcon(): string {
    return this.folder ? "folder" : "files";
  }

  protected async draw(host: Host): Promise<ReactNode> {
    const { folder: only } = this;
    const { categories, others } = host.store.listing();
    const inFolder = others.filter((f) => only === "" || topFolder(f.path) === only);
    // A tab left open on a folder that has since become a category's shows the category's notes.
    const name =
      this.category ||
      (only && inFolder.length === 0 ? categoryOf(`${only}/`, host.store.typesByName()) : null);
    const category = name ? (categories.find((c) => isCategory(c.name, name)) ?? { name, notes: [] }) : null;
    const files = category?.notes ?? inFolder;
    const grouped = byFolder(files);
    const first = grouped[0]?.path ?? "";
    /** The folder this page is about: the one chosen, or the one that holds all of a category's notes. */
    const top = category && grouped.every((g) => `${g.path}/`.startsWith(`${first}/`)) ? first : only;
    /** Null for the notes right in that folder. */
    const headingOf = (path: string) => {
      if (path === "") return "Not in a folder";
      if (path === top) return null;
      return path.slice(top === "" ? 0 : top.length + 1).replaceAll("/", " / ");
    };
    const folders = await Promise.all(
      grouped.map(async (folder) => ({
        folder,
        rows: await rowsOf(
          host.store,
          this.opened.has(folder.path)
            ? folder.files
            : folder.files.slice(0, category ? SHOWN_OF_CATEGORY : SHOWN),
        ),
      })),
    );
    return (
      <div className="mx-auto max-w-[56rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
        <PageHeader
          title={category ? "Notes" : only || "Other notes"}
          back={
            category ? (
              <a href={categoryHref(category.name)} className="link">
                {category.name}
              </a>
            ) : only ? (
              <a href={OTHER_HREF} className="link">
                Other notes
              </a>
            ) : undefined
          }
          description={
            category || only
              ? undefined
              : host.store.days().length > 0
                ? "Everything in this vault that isn’t in a collection, a category’s folder or the journal."
                : "Everything in this vault that isn’t in a collection or a category’s folder."
          }
        />
        {files.length === 0 ? (
          <EmptyState
            title={category ? "No notes here now" : only ? "Nothing in this folder now" : "No other notes"}
            illustration="caught-up"
          >
            {category
              ? `Keep a note without a type in the folder that holds the ${category.name} collections, and it is listed here.`
              : "Notes you write without a type show up here, by folder."}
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
            {/* Named only where folders are: with no heading there is no folder to hide. */}
            {category && grouped.length === 1 ? null : (
              <p className="text-muted-foreground text-sm">
                {only && !category ? "Don’t want this folder here?" : "Don’t want a folder here?"}{" "}
                <button type="button" className="link" onClick={host.openSettings}>
                  Hide it in settings
                </button>
              </p>
            )}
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
        <NoteRows host={host} rows={rows} />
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

/** Ordinary notes with their first line, and "Turn into…" under the pointer. */
export function NoteRows({ host, rows }: { host: Host; rows: Row[] }) {
  return rows.map(({ file, line }) => (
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
  ));
}
