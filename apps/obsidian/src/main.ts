import {
  folderKey,
  INBOX,
  isLeftOut,
  isScratchpad,
  newNoteText,
  SCRATCHPAD,
  type VaultType,
} from "@core/vault";
import { arrange, type BrowseState, currentBrowse, inView, narrow, pickOne } from "@core/vault/view";
import type { ViewActions, ViewRecord } from "@core/views";
import {
  type App,
  debounce,
  type Editor,
  FileSystemAdapter,
  type FuzzyMatch,
  FuzzySuggestModal,
  Keymap,
  MarkdownView,
  Notice,
  normalizePath,
  type PaneType,
  Platform,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  type TFolder,
  type ViewState,
  WorkspaceLeaf,
} from "obsidian";
import {
  type Arrangement,
  arranged,
  isPinned,
  noteOf,
  pinsMoved,
  pinToggled,
  UNARRANGED,
} from "./arrangement.ts";
import { addable } from "./ask/addable.ts";
import type { Addresses } from "./ask/addresses.ts";
import { ASK_VIEW, AskView } from "./ask/ask-view.tsx";
import { Chats } from "./ask/chats.ts";
import {
  type Connection,
  connect,
  findPrograms,
  hasRecord,
  type Listener,
  modelOf,
  modelsOf,
  type Powers,
  removeRecord,
  thisComputer,
} from "./ask/claude.ts";
import { deleteChats } from "./ask/delete-chats.ts";
import { type History, historyIn } from "./ask/history.ts";
import {
  aboutNote,
  collectionInWords,
  instructionsFor,
  noteInWords,
  type OpenNow,
  subagentInstructionsFor,
} from "./ask/open-now.ts";
import { baseFileText } from "./base-file.ts";
import { CARDS_VIEW, cardsOptions, KibakoCardsView } from "./cards-view.tsx";
import { byNearness, destinations, placeOf, placeOfNote } from "./categories.ts";
import { CATEGORY_VIEW, CategoryView } from "./category-view.tsx";
import { clearWrap } from "./code-bar.ts";
import { inFolder } from "./daily-notes.ts";
import { FolderTops } from "./folder-tops.tsx";
import { HOME_VIEW, HomeView } from "./home-view.tsx";
import { addKibakoIcon, KIBAKO_ICON } from "./icon.tsx";
import { JOURNAL_VIEW, JournalView } from "./journal-view.tsx";
import { linkOffers } from "./link-offers.ts";
import { LinkSuggest } from "./link-suggest.ts";
import { foldersMoved, isInbox, topFolder } from "./other-notes.ts";
import { OTHER_VIEW, OtherView } from "./other-view.tsx";
import { PAGE_VIEW, PageView } from "./page-view.tsx";
import { ReactView } from "./react-view.tsx";
import { keepSelection } from "./scratchpad.ts";
import { addShortNames } from "./short-names.ts";
import { focusSwitch, SIDEBAR_VIEW, type SidebarKind, SidebarView } from "./sidebar-view.tsx";
import { Store } from "./store.ts";
import { cardActions, type Host } from "./ui.tsx";

interface Settings {
  /** Open Kibako notes as pages rather than markdown. */
  openAsPage: boolean;
  /** Take colours from the Obsidian theme instead of Kibako's paper. */
  matchTheme: boolean;
  /** Go to Home whenever the vault opens. Without it, Home shows only when no tab is open. */
  startAtHome: boolean;
  /** Leave out the tabs above the left sidebar that Kibako's own row makes needless. */
  hideTabs: boolean;
  /** The month beside the days of the Journal. */
  showCalendar: boolean;
  /** Offer notes to link when the person types @ and a name. */
  linkWithAt: boolean;
  /** Keep the chats of Kibako AI, to go back to. */
  keepChats: boolean;
  /** Kibako AI has notes without a type too, except those in the folders that are left out. */
  askAllNotes: boolean;
  /** It changes what is in them without asking. */
  askDirect: boolean;
  /** What Kibako AI can do in a chat in which the person chose nothing else. */
  askWeb: boolean;
  askSubagents: boolean;
  /** Folders whose ordinary notes Kibako lists nowhere. */
  hiddenFolders: string[];
  /** The Kibako sidebar and Home have been shown once; after that the person's own choice stays. */
  welcomed: boolean;
  sidebar: Arrangement;
}

const DEFAULTS: Settings = {
  openAsPage: true,
  matchTheme: false,
  startAtHome: false,
  hideTabs: true,
  showCalendar: false,
  linkWithAt: true,
  keepChats: true,
  askAllNotes: true,
  askDirect: false,
  askWeb: true,
  askSubagents: true,
  hiddenFolders: [],
  welcomed: false,
  sidebar: UNARRANGED,
};
const FOLDERS_VIEW = "file-explorer";
const PAGE_BUTTON = "kibako-show-page";
/** The panes that are not about one file. */
const OWN_VIEWS = [HOME_VIEW, CATEGORY_VIEW, JOURNAL_VIEW, OTHER_VIEW, SIDEBAR_VIEW, ASK_VIEW];
/** Kibako's tools for assistants, which the installer puts beside its skill. */
const TOOLS = ".claude/skills/kibako/mcp.mjs";
/** Kept on this computer and not in the settings, which can sync to others: where its programs are ("" to look for them). */
const CLAUDE_PATH = "kibako-claude-path";
const NODE_PATH = "kibako-node-path";
/** Which Claude answers in Kibako AI, and which ones Claude Code last said there are. */
const MODEL = "kibako-ask-model";
const MODELS = "kibako-ask-models";
/** Where in this app its chats are kept: by a name of its own for each vault. */
const HISTORY = "kibako-chats";
/** What Claude Code calls the chats that it was told to keep nothing of. */
const UNKEPT = "kibako-unkept-chats";
/** Kibako AI has been put in the right sidebar once. */
const ASK_SHOWN = "kibako-ask-shown";

export default class KibakoPlugin extends Plugin {
  override settings: Settings = DEFAULTS;
  private store!: Store;
  private bases = new Set<KibakoCardsView>();
  /** Panes where the person asked for the markdown of this note. */
  private editing = new WeakMap<WorkspaceLeaf, string>();
  private waiting: HTMLElement | null = null;
  private tops = new FolderTops();
  private actions!: ViewActions;
  private offer!: NonNullable<Host["offer"]>;
  /** Files being made right now, so a second press does not make another. */
  private making = new Set<string>();
  private browse = new Map<string, BrowseState>();
  /** The note chance chose last, so the next one is another. */
  private picked: string | null = null;
  /** Null on a phone, which can't run Claude Code. */
  private chats: Chats | null = null;
  /** Done when the types are read and the first screen is up. */
  private started: Promise<void> = Promise.resolve();

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.store = new Store(this.app);
    this.store.hiddenFolders = this.settings.hiddenFolders;
    this.actions = cardActions(this.store);
    this.offer = linkOffers(this.app, this.store, () => this.settings.linkWithAt);
    const host = () => this.host();
    addKibakoIcon();
    // Obsidian's own, for the editor. Its API doesn't have this, so it may go.
    const { CodeMirror } = window as unknown as {
      CodeMirror?: { modeInfo?: Parameters<typeof addShortNames>[0] };
    };
    if (CodeMirror?.modeInfo) this.register(addShortNames(CodeMirror.modeInfo));

    this.registerView(HOME_VIEW, (leaf) => new HomeView(leaf, host));
    this.registerView(CATEGORY_VIEW, (leaf) => new CategoryView(leaf, host, () => this.refreshOwn()));
    this.registerView(OTHER_VIEW, (leaf) => new OtherView(leaf, host, () => this.refreshOwn()));
    this.registerView(JOURNAL_VIEW, (leaf) => new JournalView(leaf, host));
    this.registerView(SIDEBAR_VIEW, (leaf) => new SidebarView(leaf, host));
    this.registerView(PAGE_VIEW, (leaf) => new PageView(leaf, host));
    if (Platform.isDesktopApp) this.addAsk(host);
    this.registerBasesView(CARDS_VIEW, {
      name: "Kibako cards",
      icon: "gallery-vertical-end",
      options: cardsOptions,
      factory: (controller, parent) => {
        const view = new KibakoCardsView(
          controller,
          parent,
          host,
          (el) => this.ownTypeOf(el),
          (v) => this.bases.delete(v),
        );
        this.bases.add(view);
        return view;
      },
    });
    this.registerEditorSuggest(
      new LinkSuggest(
        this.app,
        this.store,
        () => this.settings.linkWithAt,
        (name, then) =>
          this.pickType(
            `What is “${name}”?`,
            async (type) => {
              const file = await this.noteNamed(type, name);
              if (file) then(file);
            },
            { label: nounOf, always: true },
          ),
      ),
    );
    this.openNotesAsPages();
    this.addCommands();
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
        if (file.extension === "md") {
          const pinned = isPinned(this.settings.sidebar, file.path);
          menu.addItem((item) =>
            item
              .setSection("action")
              .setTitle(pinned ? "Unpin from sidebar" : "Pin to sidebar")
              .setIcon(pinned ? "pin-off" : "pin")
              .onClick(() => this.pin(file)),
          );
        }
        if (this.canArchive(file)) {
          const archived = this.store.isArchived(file);
          menu.addItem((item) =>
            item
              .setSection("action")
              .setTitle(archived ? "Unarchive" : "Archive")
              .setIcon(archived ? "archive-restore" : "archive")
              .onClick(() => void this.archive(file, !archived)),
          );
        }
        if (this.store.types.size === 0 || !this.store.isOrdinary(file)) return;
        menu.addItem((item) =>
          item
            .setSection("action")
            .setTitle("Turn into…")
            .setIcon(KIBAKO_ICON)
            .onClick(() => this.turnInto(file)),
        );
      }),
    );
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        if (!info.file || !this.canKeep(info.file, editor)) return;
        menu.addItem((item) =>
          item
            .setSection("selection")
            .setTitle("Move to Inbox")
            .setIcon("inbox")
            .onClick(() => void this.keep(editor, info)),
        );
      }),
    );
    this.keepPathsInKibako(document);
    this.registerEvent(this.app.workspace.on("window-open", (win) => this.keepPathsInKibako(win.doc)));
    this.addSettingTab(new KibakoSettings(this));
    this.waiting = this.addStatusBarItem();
    this.waiting.addClass("mod-clickable");
    this.waiting.hide();
    this.registerDomEvent(this.waiting, "click", () => void this.openSuggestions());

    this.app.workspace.onLayoutReady(() => {
      this.started = this.start();
    });
    this.register(() => {
      document.body.removeClass("kibako-paper", "kibako-hide-tabs");
      clearWrap(this.app);
      this.tops.remove();
      // By leaf, not in `document`: notes can be in windows of their own.
      for (const leaf of this.app.workspace.getLeavesOfType("markdown"))
        leaf.view.containerEl.querySelector(`.${PAGE_BUTTON}`)?.remove();
    });
  }

  private async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<Settings> | null;
    this.settings = { ...DEFAULTS, ...saved, sidebar: { ...UNARRANGED, ...saved?.sidebar } };
  }

  /** Another device's settings came in with a sync. */
  override async onExternalSettingsChange(): Promise<void> {
    const { keepChats } = this.settings;
    const reach = this.reach();
    await this.loadSettings();
    if (keepChats !== this.settings.keepChats) this.chats?.keepsChanged();
    this.chats?.powersChanged();
    this.hide(reach);
    if (this.store.ready) await this.refresh();
  }

  private async start(): Promise<void> {
    // First, so that nothing that changes during the reading is missed.
    this.watch();
    // A type file that can't be read must not keep everything else from showing.
    await Promise.allSettled([this.store.loadTypes(), this.store.loadSuggestions()]);
    this.store.ready = true;
    // What was open and is asked about again has its type now.
    void this.chats?.restore();
    // Tabs from when suggestions had a page of their own, which nothing draws any more.
    // Without `active`, which would bring each one forward.
    const old = this.app.workspace.getLeavesOfType("kibako-suggestions");
    await Promise.allSettled(old.map((leaf) => leaf.setViewState(this.inboxState())));
    await this.refresh();
    await this.welcome();
    // Once: someone who closes it finds it again as a command.
    if (this.chats && !this.app.loadLocalStorage(ASK_SHOWN)) {
      await this.app.workspace.ensureSideLeaf(ASK_VIEW, "right", { active: false, reveal: false });
      this.app.saveLocalStorage(ASK_SHOWN, true);
    }
  }

  /**
   * Obsidian drops a plugin's views when it starts without the plugin, so turning it on again brings
   * them back. Only the person does this; it does not run each time Obsidian starts.
   */
  override onUserEnable(): void {
    this.app.workspace.onLayoutReady(() => void this.started.then(() => this.show()));
  }

  private host(): Host {
    return {
      app: this.app,
      store: this.store,
      actions: this.actions,
      matchTheme: this.settings.matchTheme,
      openPage: (path, pane) => void this.open(this.app.workspace.getLeaf(pane), path, PAGE_VIEW),
      openChange: ({ note, file }, pane) =>
        void this.open(this.app.workspace.getLeaf(pane), note, PAGE_VIEW, { change: file }),
      decided: ({ file, note, change }, approved) => {
        this.chats?.decided({ file, note, deletes: !change }, approved ? "approved" : "rejected");
        // The next one takes its place at once, and looks much like it.
        new Notice(approved ? "Approved" : "Rejected");
      },
      openMarkdown: (leaf, path, line, quietly) => void this.openMarkdown(leaf, path, line, quietly),
      openCollection: (type, pane) => void this.openCollection(type, pane),
      openSuggestions: (pane = false) => void this.openSuggestions(pane),
      openHome: (pane = false) => void this.openHome(pane),
      openOther: (pane = false, folder) => void this.openOther(pane, folder),
      openJournal: (pane = false) => void this.openJournal(pane),
      // Obsidian's own, so that the person's template, folder and format are used.
      openToday: () => this.command("daily-notes", "Turn on Daily notes"),
      openDay: (date) => void this.openDay(date),
      calendarShown: this.settings.showCalendar,
      showCalendar: (showCalendar) => void this.saveOwn({ showCalendar }),
      write: (file, pane, line) =>
        void this.app.workspace.getLeaf(pane).openFile(file, {
          // Obsidian opens today's note this way too, also for someone whose notes open for reading.
          state: { mode: "source" },
          ...(line === undefined ? {} : { eState: { line: line - 1 } }),
        }),
      openCategory: (name, pane) => void this.openCategory(name, pane),
      openNotesOf: (category, pane) => void this.openOther(pane, "", category),
      turnInto: (file) => this.turnInto(file),
      archive: (file, archived) => void this.archive(file, archived),
      move: (file, folder) => void this.move(file, folder),
      moveTo: (file) => this.moveTo(file),
      newIn: (folder) => void this.newIn(folder),
      offer: this.offer,
      openSettings: () => {
        // Not in Obsidian's published types, but what its own "Settings" button does.
        const { setting } = this.app as unknown as {
          setting?: { open: () => void; openTabById: (id: string) => void };
        };
        setting?.open();
        setting?.openTabById(this.manifest.id);
      },
      findNote: () => this.command("switcher:open", "Turn on Quick switcher"),
      findKeys: this.keysOf("switcher:open"),
      searchKeys: this.keysOf("editor:open-search"),
      showSidebar: (kind) => void this.showSidebar(kind),
      newNote: () => void this.pickAndCreate(),
      newNoteOf: (type) => void this.newNote(type),
      browse: this.browse,
      pick: (type, from) => void this.pick(type, from),
      current: this.current(),
      railShown: this.shows(SIDEBAR_VIEW),
      sidebar: this.settings.sidebar,
      arrangeSidebar: (sidebar) => void this.arrangeSidebar(sidebar),
    };
  }

  /** For the sidebar's highlight: a pinned note is on its own row, any other in the list it belongs to. */
  private current(): string | null {
    const { file } = (this.app.workspace.getMostRecentLeaf()?.view ?? {}) as { file?: TFile | null };
    return file && isPinned(this.settings.sidebar, file.path) ? noteOf(file.path) : this.place();
  }

  /** What the main pane shows, or the list that note is in. The sidebar itself being clicked changes nothing. */
  private place(): string | null {
    const view = this.app.workspace.getMostRecentLeaf()?.view;
    if (!view) return null;
    if (view.getViewType() === HOME_VIEW) return "home";
    if (view.getViewType() === JOURNAL_VIEW) return "journal";
    if (view instanceof CategoryView) return `category:${view.category}`;
    if (view instanceof OtherView) {
      if (view.category !== "") return `notes:${view.category}`;
      if (view.folder === "") return "other";
      // The tab can be older than the way the folder is written now.
      return `folder:${isInbox(view.folder) ? (this.store.inboxFolder() ?? INBOX) : view.folder}`;
    }
    const { file } = view as { file?: TFile | null };
    if (!file) return null;
    const type = this.typeOfBase(file.path) ?? this.store.typeAt(file.path);
    if (type) return `type:${type.id}`;
    if (!this.store.ordinaryNotes().includes(file)) return null;
    if (this.store.dateOf(file) !== null) return "journal";
    const place = placeOfNote(file.path, this.store.typesByName());
    if (place) return "type" in place ? `type:${place.type.id}` : `notes:${place.category}`;
    const folder = topFolder(file.path);
    return folder === null ? noteOf(file.path) : `folder:${folder}`;
  }

  private basePath(type: VaultType): string {
    return normalizePath(`${type.folder}/${type.name}.base`);
  }

  private typeOfBase(path: string): VaultType | null {
    return [...this.store.types.values()].find((t) => this.basePath(t) === path) ?? null;
  }

  private ownTypeOf(el: HTMLElement): VaultType | null {
    const leaf = this.app.workspace.getLeavesOfType("bases").find((l) => l.view.containerEl.contains(el));
    const path = (leaf?.view as { file?: TFile | null } | undefined)?.file?.path;
    return path ? this.typeOfBase(path) : null;
  }

  /** For Kibako AI: null when it has only notes with a type, otherwise the folders whose other notes it doesn't get. */
  private allNotesBut(): string[] | null {
    return this.settings.askAllNotes ? this.store.leftOut() : null;
  }
  /** What its program is started with, and so can't be told later. */
  private reach(): string {
    return JSON.stringify([this.allNotesBut(), this.settings.askDirect]);
  }
  /** After the settings changed; `reach` is what it was before. */
  private hide(reach: string): void {
    this.store.hiddenFolders = this.settings.hiddenFolders;
    if (reach !== this.reach()) this.chats?.reachChanged();
  }

  async saveSettings(next: Partial<Settings>): Promise<void> {
    const reach = this.reach();
    this.settings = { ...this.settings, ...next };
    this.hide(reach);
    await this.saveData(this.settings);
    await this.refresh();
  }

  /** Only Kibako's own panes list the collections, so no note is drawn again. */
  private arrangeSidebar(sidebar: Arrangement): Promise<void> {
    return this.saveOwn({ sidebar });
  }

  /** What only Kibako's own panes show. */
  private async saveOwn(next: Partial<Settings>): Promise<void> {
    this.settings = { ...this.settings, ...next };
    await Promise.all([this.saveData(this.settings), this.refreshOwn()]);
  }

  private pin(file: TFile): void {
    const next = pinToggled(this.settings.sidebar, file.path);
    void this.arrangeSidebar(next);
    // Otherwise the sidebar shows it.
    if (this.shows(SIDEBAR_VIEW)) return;
    const pinned = isPinned(next, file.path);
    new Notice(
      `${pinned ? "Pinned" : "Unpinned"} “${file.basename}” ${pinned ? "to" : "from"} the Kibako sidebar`,
    );
  }

  /** Draw every open page and card view again. */
  private async refresh(): Promise<void> {
    const count = this.store.suggestions.length;
    this.waiting?.setText(count === 1 ? "1 suggestion" : `${count} suggestions`);
    this.waiting?.toggle(count > 0);
    // One pane that fails must not keep the others from being drawn.
    await Promise.allSettled([...this.noteViews().map((view) => view.refresh()), this.refreshOwn()]);
    this.addPageButtons();
  }

  private noteViews(): (PageView | KibakoCardsView)[] {
    const pages = this.app.workspace
      .getLeavesOfType(PAGE_VIEW)
      .flatMap(({ view }) => (view instanceof PageView ? [view] : []));
    return [...pages, ...this.bases];
  }

  private ownViews(): ReactView[] {
    return OWN_VIEWS.flatMap((type) => this.app.workspace.getLeavesOfType(type)).flatMap(({ view }) =>
      view instanceof ReactView ? [view] : [],
    );
  }

  /** Home, the Inbox and the sidebar: also drawn again when only the person's place has changed. */
  private async refreshOwn(): Promise<void> {
    // Obsidian's own panes: the left side, whichever list is in it, and notes in the editor.
    document.body.toggleClass("kibako-paper", !this.settings.matchTheme);
    document.body.toggleClass("kibako-hide-tabs", this.settings.hideTabs);
    this.drawTops();
    const leaves = OWN_VIEWS.flatMap((type) => this.app.workspace.getLeavesOfType(type));
    await Promise.allSettled(
      leaves.map(({ view }) => (view instanceof ReactView ? view.refresh() : undefined)),
    );
  }

  private watch(): void {
    const { vault, workspace, metadataCache } = this.app;
    let types = false;
    let suggestions = false;
    // A sync changes hundreds of files in a row: they are taken together, a few times a second.
    const settle = debounce(async () => {
      const loads = [
        types ? this.store.loadTypes() : undefined,
        suggestions ? this.store.loadSuggestions() : undefined,
      ];
      types = false;
      suggestions = false;
      await Promise.allSettled(loads);
      if (this.store.ready) await this.refresh();
    }, 200);
    const changed = (path: string) => {
      types ||= this.store.isTypeFile(path);
      suggestions ||= this.store.isSuggestionFile(path);
      settle();
    };
    const moved = (path: string) => {
      this.store.forget(path);
      changed(path);
    };
    // Bases redraws when properties change; body edits (a new ingredient) only show up here.
    this.registerEvent(vault.on("modify", (file) => changed(file.path)));
    this.registerEvent(vault.on("create", (file) => moved(file.path)));
    this.registerEvent(vault.on("delete", (file) => moved(file.path)));
    this.registerEvent(
      vault.on("rename", (file, old) => {
        moved(old);
        moved(file.path);
        // First: what follows draws the chat of what is open.
        this.chats?.moved(old, file.path);
        // Obsidian says this of each file in a folder too.
        const pins = pinsMoved(this.settings.sidebar, old, file.path);
        if (pins !== this.settings.sidebar) void this.arrangeSidebar(pins);
        // Or what the person hides would be shown, and Kibako AI could read it.
        const hiddenFolders = foldersMoved(this.settings.hiddenFolders, old, file.path);
        if (hiddenFolders !== this.settings.hiddenFolders) void this.saveSettings({ hiddenFolders });
      }),
    );
    const placed = debounce(() => {
      if (!this.store.ready) return;
      this.addPageButtons();
      void this.refreshOwn();
      seen();
    }, 50);
    // What changed while a pane was out of sight is drawn once it is looked at.
    const seen = debounce(
      () => {
        for (const view of [...this.noteViews(), ...this.ownViews()])
          if (view.redraw.stale) void view.refresh();
      },
      50,
      true,
    );
    this.register(() => {
      settle.cancel();
      placed.cancel();
      seen.cancel();
    });
    this.registerEvent(workspace.on("resize", seen));
    this.registerEvent(workspace.on("layout-change", placed));
    this.registerEvent(workspace.on("active-leaf-change", placed));
    this.registerEvent(workspace.on("file-open", placed));
    // A new note's type is known only once Obsidian has indexed it.
    this.registerEvent(metadataCache.on("changed", settle));
    this.registerEvent(metadataCache.on("resolved", settle));
    // "Due tomorrow" is wrong the day after, also in a pane nobody touched since.
    let day = new Date().toDateString();
    this.registerInterval(
      window.setInterval(() => {
        const today = new Date().toDateString();
        if (today === day) return;
        day = today;
        settle();
      }, 60_000),
    );
  }

  // ---- Kibako AI ----

  private addAsk(host: () => Host): void {
    const openNow = () => this.openNow();
    const chats = new Chats({
      openNow,
      mayHave: (path) => this.settings.askAllNotes && !isLeftOut(path, this.store.leftOut()),
      inWords: (open) => this.inWords(open),
      ...addable(this.app, this.store, (file) => this.saveEditorsOf(file)),
      waits: (file) => this.app.vault.adapter.exists(file),
      openAt: (path) => {
        const file = this.app.vault.getFileByPath(path);
        return file && this.openAs(file);
      },
      connect: (to, session, powers, addresses) => this.connectClaude(to, session, powers, addresses),
      recalls: (session) => {
        const computer = thisComputer();
        return computer !== null && hasRecord(computer, session);
      },
      forget: (session) => {
        const remove = () => {
          const computer = thisComputer();
          if (computer) removeRecord(computer, session);
        };
        remove();
        // One that was writing it until now can take a few seconds to end, and writes a last line then.
        window.setTimeout(remove, 5000);
      },
      keeps: () => this.settings.keepChats,
      history: this.history(),
      powers: () => ({ web: this.settings.askWeb, subagents: this.settings.askSubagents }),
      model: () => modelOf(this.app.loadLocalStorage(MODEL)),
      keepModel: (model) => this.app.saveLocalStorage(MODEL, model),
      models: () => modelsOf(this.app.loadLocalStorage(MODELS)),
      keepModels: (models) => this.app.saveLocalStorage(MODELS, models),
      refused: (name) => void new Notice(`${name} can’t be used with your Claude account`),
    });
    this.chats = chats;
    this.removeUnkept();
    this.registerView(ASK_VIEW, (leaf) => new AskView(leaf, host, chats, openNow));
    this.register(() => chats.close());
    // Reloading or closing the window doesn't unload plugins.
    this.registerDomEvent(window, "beforeunload", () => chats.close());
    this.addCommand({
      id: "ask",
      name: "Open AI chat",
      callback: () => void this.showAsk(),
    });
  }

  private async showAsk(): Promise<void> {
    const leaf = await this.app.workspace.ensureSideLeaf(ASK_VIEW, "right", { active: true, reveal: true });
    if (leaf.view instanceof AskView) leaf.view.focusBox();
  }

  /** Claude Code's names for the chats that were not to be kept. */
  private unkept(): string[] {
    const ids: unknown = this.app.loadLocalStorage(UNKEPT);
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  }
  /** What it wrote down of them when Obsidian was closed in the middle of an answer. */
  private removeUnkept(): void {
    const ids = this.unkept();
    const computer = ids.length > 0 ? thisComputer() : null;
    if (!computer) return;
    for (const id of ids) removeRecord(computer, id);
    this.app.saveLocalStorage(UNKEPT, null);
  }

  /** Of what is kept on this computer. */
  private kept(key: string): string | null {
    const value: unknown = this.app.loadLocalStorage(key);
    return typeof value === "string" ? value : null;
  }
  programPath(key: string): string {
    return this.kept(key) ?? "";
  }

  /** All vaults share the place where an app keeps things on this computer. */
  private history(): History {
    const name = this.kept(HISTORY) ?? `${HISTORY}-${crypto.randomUUID()}`;
    this.app.saveLocalStorage(HISTORY, name);
    const { all, put, remove } = historyIn(name);
    let isSaid = false;
    const failed = (error: unknown) => {
      console.error("Kibako AI's chats", error);
      if (!isSaid) new Notice("Kibako AI’s chats could not be kept on this computer.");
      isSaid = true;
    };
    return {
      all: () =>
        all().catch((error) => {
          failed(error);
          return [];
        }),
      put: (chat) => put(chat).catch(failed),
      remove: (ids) => remove(ids).catch(failed),
    };
  }

  async keepChats(keepChats: boolean): Promise<void> {
    const saved = this.saveSettings({ keepChats });
    this.chats?.keepsChanged();
    await saved;
  }
  async usePowers(powers: Partial<Pick<Settings, "askWeb" | "askSubagents">>): Promise<void> {
    const saved = this.saveSettings(powers);
    this.chats?.powersChanged();
    await saved;
  }
  deleteChats(): void {
    if (!this.chats?.past.length) new Notice("There are no chats to delete.");
    else
      deleteChats(
        this.chats,
        this.chats.past.map(({ id }) => id),
      );
  }

  private async connectClaude(
    to: Listener,
    session: string | null,
    powers: Powers,
    addresses: Addresses,
  ): Promise<Connection> {
    const { adapter } = this.app.vault;
    const computer = thisComputer();
    if (!computer || !(adapter instanceof FileSystemAdapter))
      throw new Error("Kibako AI needs Obsidian on a computer.");
    const server = adapter.getFullPath(TOOLS);
    if (!computer.exists(server))
      throw new Error(`Kibako’s note tools are not in this vault (${TOOLS}). Install Kibako in it again.`);
    const programs = await findPrograms(computer, {
      claude: this.programPath(CLAUDE_PATH),
      node: this.programPath(NODE_PATH),
    });
    return connect(
      computer,
      programs,
      {
        server,
        vault: adapter.getBasePath(),
        allNotesBut: this.allNotesBut(),
        direct: this.settings.askDirect,
        instructions: instructionsFor(
          { hasAllNotes: this.settings.askAllNotes, isDirect: this.settings.askDirect },
          powers,
        ),
        powers,
        addresses,
        instructionsForSubagents: subagentInstructionsFor(powers),
        model: modelOf(this.app.loadLocalStorage(MODEL)),
        folder: adapter.getFullPath(this.manifest.dir ?? this.app.vault.configDir),
        session,
        unkept: (id) => this.app.saveLocalStorage(UNKEPT, [...this.unkept(), id].slice(-100)),
      },
      to,
    );
  }

  /** The file of each note that was open: it stays the same one when it is renamed. */
  private opened = new WeakMap<OpenNow, TFile>();

  /** What the main pane shows, when that is a note or a collection. */
  private openNow(): OpenNow | null {
    const file = (this.app.workspace.getMostRecentLeaf()?.view as { file?: TFile | null } | undefined)?.file;
    return file ? this.openAs(file) : null;
  }
  private openAs(file: TFile): OpenNow | null {
    const { path } = file;
    const own = this.typeOfBase(path);
    if (own) return { kind: "collection", path, title: own.name, type: own };
    if (file.extension !== "md") return null;
    const type = this.store.typeAt(path);
    const open: OpenNow = type
      ? { kind: "note", path, title: file.basename, type }
      : { kind: "ordinary", path, title: file.basename };
    this.opened.set(open, file);
    return open;
  }

  private async inWords(open: OpenNow): Promise<{ words: string; about: string }> {
    if (open.kind === "collection") {
      const { shown, all, inCards } = await this.shownOf(open.type);
      const some = shown.length === all ? "" : `, ${shown.length} of ${all}`;
      return { words: collectionInWords(open, shown, all, inCards), about: `${open.title}${some}` };
    }
    // Asked about a while ago, it may have another name now.
    const file = this.opened.get(open) ?? this.app.vault.getFileByPath(open.path);
    if (!file) throw new Error(`${open.path} is not there`);
    await this.saveEditorsOf(file);
    const text = await this.app.vault.read(file);
    return {
      words: noteInWords({ ...open, path: file.path }, text),
      about: aboutNote(file.basename, text),
    };
  }

  /**
   * The notes of the collection in the main pane as the person sees them: searched, narrowed and in order. All of
   * them when it is on Obsidian's own table (not `inCards`), which doesn't say what it shows.
   */
  private async shownOf(type: VaultType): Promise<{ shown: ViewRecord[]; all: number; inCards: boolean }> {
    const of = this.store.collections().find((c) => c.type.id === type.id);
    const pane = this.app.workspace.getMostRecentLeaf()?.view.containerEl;
    const cards = pane && [...this.bases].find((base) => base.isIn(pane));
    const notes = cards?.notes ?? (await this.store.readAll([...(of?.files ?? []), ...(of?.archived ?? [])]));
    const spec = type.view.collection.browse;
    const chosen = cards ? this.browse.get(type.id) : undefined;
    const state = spec && currentBrowse(spec, chosen);
    const archived = chosen?.archived;
    const records = inView(
      notes.filter((n) => n.type.id === type.id).map((n) => n.record),
      archived,
    );
    const live = of?.files.length ?? 0;
    const away = of?.archived.length ?? 0;
    return {
      inCards: cards !== undefined,
      shown:
        spec && state
          ? arrange(narrow(records, spec, state), spec, state).flatMap((g) => g.records)
          : [...records],
      all: archived === "with" ? live + away : archived === "only" ? away : live,
    };
  }

  // ---- The left sidebar ----

  private drawTops(): void {
    const folders = this.app.workspace.getLeavesOfType(FOLDERS_VIEW);
    this.tops.draw(
      folders.map((leaf) => leaf.view.containerEl),
      this.host(),
    );
  }

  private async showSidebar(kind: SidebarKind): Promise<void> {
    const type = kind === "kibako" ? SIDEBAR_VIEW : FOLDERS_VIEW;
    const leaf = await this.app.workspace.ensureSideLeaf(type, "left", { active: false, reveal: true });
    this.drawTops();
    // A sidebar that was just made is drawn by the next frame.
    window.requestAnimationFrame(() => focusSwitch(leaf.view.containerEl));
  }

  private async toggleSidebar(): Promise<void> {
    await this.showSidebar(this.host().railShown ? "folders" : "kibako");
  }

  /** The first time: show the sidebar and Home. Later: leave the workspace as it was left. */
  private async welcome(): Promise<void> {
    if (!this.settings.welcomed) {
      await this.show();
      await this.saveSettings({ welcomed: true });
      return;
    }
    let nothingOpen = true;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (leaf.view.getViewType() !== "empty") nothingOpen = false;
    });
    if (nothingOpen) await this.openHome(false);
    else if (this.settings.startAtHome) await this.showHome();
  }

  /** The sidebar and Home, for someone who has just turned Kibako on. */
  private async show(): Promise<void> {
    await this.app.workspace.ensureSideLeaf(SIDEBAR_VIEW, "left", { active: false, reveal: true });
    await this.showHome();
  }

  private async showHome(): Promise<void> {
    const open = this.app.workspace.getLeavesOfType(HOME_VIEW)[0];
    if (open) await this.app.workspace.revealLeaf(open);
    else await this.openHome("tab");
  }

  /**
   * A folder in the bar above a note would swap the sidebar for Obsidian's file list. While that list is not
   * what the person has open, it leads to Kibako's page for the folder, when there is one.
   */
  private keepPathsInKibako(doc: Document): void {
    const open = (event: MouseEvent) => {
      const crumb = (event.target as Element).closest?.(".view-header-breadcrumb");
      if (!crumb || event.button !== 0 || this.shows(FOLDERS_VIEW)) return;
      const crumbs = [...(crumb.parentElement?.querySelectorAll(".view-header-breadcrumb") ?? [])];
      const folder = crumbs
        .slice(0, crumbs.indexOf(crumb) + 1)
        .map((el) => el.textContent)
        .join("/");
      const place = placeOf(folder, this.store.typesByName());
      const daily = this.store.dailyNotes();
      // Also the folders of the years in it, when the days are kept that way.
      const journal =
        !place &&
        daily !== null &&
        folderKey(daily.folder) !== "" &&
        inFolder(`${folder}/`, daily.folder) &&
        this.store.days().some((day) => inFolder(day.file.path, folder));
      const { inbox, others } = this.store.listing(true);
      const loose =
        folder === this.store.inboxFolder() ||
        [...inbox, ...others].some((file) => topFolder(file.path) === folder);
      if (!place && !journal && !loose) return;
      event.stopPropagation();
      const pane = Keymap.isModEvent(event);
      if (journal) void this.openJournal(pane);
      else if (!place) void this.openOther(pane, folder);
      else if ("type" in place) void this.openCollection(place.type, pane);
      else void this.openCategory(place.category, pane);
    };
    // Before Obsidian's own answer, which is on the folder's name itself.
    this.registerDomEvent(doc, "click", open, { capture: true });
  }

  /** Whether this list is what the left sidebar shows now. */
  private shows(view: string): boolean {
    const { workspace } = this.app;
    return (
      !workspace.leftSplit.collapsed &&
      workspace.getLeavesOfType(view).some((leaf) => leaf.view.containerEl.isShown())
    );
  }

  // ---- Opening notes ----

  /**
   * Obsidian has no hook for "open this markdown file in my view", so, like other plugins that draw
   * markdown their own way, this answers the request for a markdown view of a Kibako note with its page.
   */
  private openNotesAsPages(): void {
    const plugin = this;
    // Another plugin may have patched on top of this one, so the patch can stay behind after unloading.
    let active = true;
    const original = WorkspaceLeaf.prototype.setViewState;
    const patched = function (this: WorkspaceLeaf, state: ViewState, eState?: unknown) {
      const path = active && state.type === "markdown" ? state.state?.file : undefined;
      if (typeof path === "string") {
        if (plugin.editing.get(this) !== path) {
          plugin.editing.delete(this);
          if (plugin.settings.openAsPage && plugin.isKibakoNote(path)) {
            return original.call(this, { ...state, type: PAGE_VIEW, state: { file: path } }, eState);
          }
        }
      }
      return original.call(this, state, eState);
    };
    WorkspaceLeaf.prototype.setViewState = patched;
    this.register(() => {
      active = false;
      if (WorkspaceLeaf.prototype.setViewState === patched) WorkspaceLeaf.prototype.setViewState = original;
    });
  }

  private isKibakoNote(path: string): boolean {
    const file = this.app.vault.getAbstractFileByPath(path);
    const id = file instanceof TFile ? this.store.typeIdOf(file) : null;
    return id !== null && this.store.types.has(id);
  }

  private async open(
    leaf: WorkspaceLeaf,
    path: string,
    type: string,
    { eState, active = true, change }: { eState?: unknown; active?: boolean; change?: string } = {},
  ): Promise<void> {
    if (type === "markdown") this.editing.set(leaf, path);
    else this.editing.delete(leaf);
    await leaf.setViewState({ type, state: { file: path, ...(change && { change }) }, active }, eState);
  }

  private async openMarkdown(
    leaf: WorkspaceLeaf,
    path: string,
    line?: number,
    quietly = false,
  ): Promise<void> {
    const eState = line === undefined ? undefined : { line: line - 1 };
    await this.open(leaf, path, "markdown", { eState, active: !quietly });
  }

  /** The note in the main pane, shown as its page or as markdown. Not a base or another plugin's view of it. */
  private activeNote(): { leaf: WorkspaceLeaf; file: TFile; asPage: boolean } | null {
    const leaf = this.app.workspace.getMostRecentLeaf();
    const view = leaf?.view;
    if (!leaf || !(view instanceof PageView || view instanceof MarkdownView) || !view.file) return null;
    return { leaf, file: view.file, asPage: view instanceof PageView };
  }

  /** Markdown panes of Kibako notes get a button back to the page. */
  private addPageButtons(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as MarkdownView;
      if (!view.file || typeof view.addAction !== "function") continue;
      const wanted = this.isKibakoNote(view.file.path);
      const button = view.containerEl.querySelector<HTMLElement>(`.${PAGE_BUTTON}`);
      if (button) button.toggle(wanted);
      else if (wanted)
        view
          .addAction("book-open-text", "Show as page", () => {
            if (view.file) void this.open(view.leaf, view.file.path, PAGE_VIEW);
          })
          .addClass(PAGE_BUTTON);
    }
  }

  // ---- Commands ----

  private addCommands(): void {
    const openCollection = () =>
      this.pickType("Open which collection?", (type) => void this.openCollection(type, false));
    this.addRibbonIcon(KIBAKO_ICON, "Kibako home", (event) => void this.openHome(Keymap.isModEvent(event)));
    this.addCommand({ id: "open-home", name: "Open home", callback: () => void this.openHome(false) });
    this.addCommand({
      id: "toggle-sidebar",
      name: "Switch sidebar between Kibako and folders",
      callback: () => void this.toggleSidebar(),
    });
    this.addCommand({ id: "open-collection", name: "Open collection", callback: openCollection });
    this.addCommand({
      id: "open-journal",
      name: "Open journal",
      callback: () => void this.openJournal(false),
    });
    this.addCommand({
      id: "open-scratchpad",
      name: "Open scratchpad",
      callback: () => void this.openScratchpad(),
    });
    this.addCommand({
      id: "keep-from-scratchpad",
      name: "Move selection to Inbox",
      editorCheckCallback: (checking, editor, info) => {
        if (!info.file || !this.canKeep(info.file, editor)) return false;
        if (!checking) void this.keep(editor, info);
        return true;
      },
    });
    this.addCommand({
      id: "open-other",
      name: "Open other notes",
      callback: () => void this.openOther(false),
    });
    this.addCommand({
      id: "turn-into",
      name: "Turn this note into…",
      checkCallback: (checking) => {
        const file = this.activeNote()?.file;
        if (!file || this.store.types.size === 0 || !this.store.isOrdinary(file)) return false;
        if (!checking) this.turnInto(file);
        return true;
      },
    });
    this.addCommand({
      id: "archive",
      name: "Archive or unarchive this note",
      checkCallback: (checking) => {
        const file = this.activeNote()?.file;
        if (!file || !this.canArchive(file)) return false;
        if (!checking) void this.archive(file, !this.store.isArchived(file));
        return true;
      },
    });
    this.addCommand({ id: "new-note", name: "New note", callback: () => void this.pickAndCreate() });
    this.addCommand({
      id: "review-suggestions",
      name: "Review suggestions",
      callback: () => {
        if (this.store.ready && this.store.suggestions.length === 0)
          new Notice("No suggestions are waiting.");
        void this.openSuggestions();
      },
    });
    this.addCommand({
      id: "toggle-page",
      name: "Switch between page and markdown",
      checkCallback: (checking) => {
        const note = this.activeNote();
        // A page whose type is broken can still be switched to its markdown.
        if (!note || !(note.asPage || this.isKibakoNote(note.file.path))) return false;
        if (!checking) void this.open(note.leaf, note.file.path, note.asPage ? "markdown" : PAGE_VIEW);
        return true;
      },
    });
  }

  private pickType(
    placeholder: string,
    then: (type: VaultType) => void,
    { label = (type: VaultType) => type.name, always = false, types = this.store.typesByName() } = {},
  ): void {
    if (types.length === 0) new Notice("There are no types yet. Add one to the _types folder.");
    else if (types.length === 1 && types[0] && !always) then(types[0]);
    else
      new Picker(
        this.app,
        placeholder,
        types.map((type) => typeChoice(type, then, label)),
      ).open();
  }

  private async pickAndCreate(): Promise<void> {
    // Until the types are read it would seem that there are none.
    await this.started;
    // What the person is at comes first, so that Enter is enough; anywhere else, a note of no type.
    const { near, rest } = byNearness(this.store.typesByName(), this.place());
    const choices = (types: VaultType[]) =>
      types.map((type) => typeChoice(type, (t) => void this.newNote(t), nounOf));
    const inbox = this.store.inboxToWrite();
    // Without an inbox, where Obsidian puts new notes.
    const folder =
      inbox ??
      this.app.fileManager
        .getNewFileParent(this.app.workspace.getActiveFile()?.path ?? "")
        .path.replace(/^\/$/, "");
    const plain: Choice = {
      name: "Note",
      beside: inbox === null ? folder || "Top of the vault" : "Inbox",
      choose: () => void this.newIn(folder),
    };
    if (near.length + rest.length === 0) plain.choose();
    else new Picker(this.app, "A new what?", [...choices(near), plain, ...choices(rest)]).open();
  }

  /** Words still being typed are saved first, so a change is made to the note as the person sees it. */
  private async saveEditorsOf(file: TFile): Promise<WorkspaceLeaf[]> {
    const editors = this.app.workspace
      .getLeavesOfType("markdown")
      .filter(({ view }) => view instanceof MarkdownView && view.file === file);
    await Promise.all(editors.map(({ view }) => (view as MarkdownView).save()));
    return editors;
  }

  /** Not a day of the journal or a note in a hidden folder, which have no list to leave. */
  private canArchive(file: TFile): boolean {
    if (this.isKibakoNote(file.path)) return true;
    const listed = this.store.types.size > 0 && this.store.ordinaryNotes().includes(file);
    return listed && this.store.dateOf(file) === null;
  }

  private async archive(file: TFile, archived: boolean): Promise<void> {
    await this.saveEditorsOf(file);
    const result = await this.store.setArchived(file.path, archived);
    const list = this.store.typeAt(file.path)?.name ?? this.store.listNameOf(file);
    if (!result.ok) new Notice(result.message);
    else if (archived)
      new Notice(
        this.isKibakoNote(file.path)
          ? `Archived “${file.basename}”. To see it in ${list}, choose “Show archived” there.`
          : `Archived “${file.basename}”. To see it, use the button at the end of the notes in ${list}.`,
      );
    else new Notice(`“${file.basename}” is back in ${list}.`);
  }

  /** A type file can write "Ideas" for the folder "ideas". */
  private asWritten(folder: string): string {
    const { vault } = this.app;
    const same = (f: TFolder) => f.path.toLowerCase() === folder.toLowerCase();
    return vault.getFolderByPath(folder)?.path ?? vault.getAllFolders().find(same)?.path ?? folder;
  }

  /** As Obsidian's own "Move file to…": links to the note follow it. */
  private move(file: TFile, wanted: string): Promise<void> {
    return this.make(`move ${file.path}`, async () => {
      const folder = this.asWritten(wanted);
      const from = file.path.slice(0, Math.max(file.path.lastIndexOf("/"), 0));
      const to = normalizePath(`${folder}/${file.name}`);
      const where =
        folder !== "" && folder === this.store.inboxFolder() ? "the Inbox" : folder || "the top of the vault";
      if (to === file.path) return;
      if (this.app.vault.getAbstractFileByPath(to)) {
        new Notice(`There is already a “${file.basename}” in ${where}. Rename one of them first.`);
        return;
      }
      const made = folder !== "" && !this.app.vault.getFolderByPath(folder);
      if (made) await this.ensureFolder(folder);
      await this.app.fileManager.renameFile(file, to);
      const place = placeOfNote(file.path, this.store.typesByName());
      const list = place && ("type" in place ? place.type.name : place.category);
      const said = createFragment((el) => {
        const inNew = made ? `, in a new folder “${folder}”` : "";
        el.appendText(`Moved “${file.basename}” to ${list ? `the notes in ${list}` : where}${inNew}. `);
        el.createEl("button", { text: "Undo" }).addEventListener("click", async () => {
          await this.move(file, from);
          const left = made ? this.app.vault.getFolderByPath(folder) : null;
          if (left?.children.length === 0) await this.app.fileManager.trashFile(left);
        });
      });
      new Notice(said, 10_000);
    });
  }

  private moveTo(file: TFile): void {
    const { store, app, settings } = this;
    const listed = arranged(store.listing(), settings.sidebar);
    // Not where it would be out of sight, or a day of the journal.
    const places = destinations(listed, store.typesByName(), file.path).filter(({ folder }) =>
      store.listsByFolder(`${folder}/${file.name}`),
    );
    if (places.length === 0) new Notice("There is no collection or category to move it to yet.");
    else
      new Picker(
        app,
        `Move “${file.basename}” to…`,
        places.map(({ name, isCategory, category, folder }) => ({
          name,
          beside: isCategory ? "Category" : category,
          choose: () => void this.move(file, folder),
        })),
      ).open();
  }

  /** The tab that has it already comes forward, so that it is not open twice. */
  private openScratchpad(): Promise<void> {
    return this.make("scratchpad", async () => {
      const file = this.store.scratchpad() ?? (await this.createFresh(SCRATCHPAD, ""));
      const open = this.app.workspace
        .getLeavesOfType("markdown")
        // A tab nobody has looked at since Obsidian started has no view yet, only its state.
        .find((leaf) => leaf.getViewState().state?.file === file.path);
      if (!open) return this.host().write(file, false);
      await this.app.workspace.revealLeaf(open);
      this.app.workspace.setActiveLeaf(open, { focus: true });
    });
  }

  /** Whether something is chosen in the scratchpad, and there can be an inbox to see it in. */
  private canKeep(file: TFile, editor: Editor): boolean {
    return (
      isScratchpad(file.path) && editor.getSelection().trim() !== "" && this.store.inboxToWrite() !== null
    );
  }

  /** What is chosen in the scratchpad becomes a note in the inbox. */
  private keep(editor: Editor, info: { file: TFile | null }): Promise<void> {
    return this.make("keep", async () => {
      const { file, moved } = await keepSelection(this.app, editor, {
        create: (path, text) => this.createFresh(path, text),
        isListed: (path) => this.store.listsByFolder(path),
        // Its tab may show another note by now.
        isOpen: () => info.file !== null && isScratchpad(info.file.path),
      });
      const said = createFragment((el) => {
        el.appendText(
          moved
            ? `Moved to the Inbox as “${file.basename}”. `
            : `Copied to the Inbox as “${file.basename}”. The words are still in the scratchpad too, because it changed meanwhile. `,
        );
        el.createEl("button", { text: "Open" }).addEventListener("click", () =>
          this.host().write(file, false),
        );
      });
      new Notice(said, 10_000);
    });
  }

  /** Named like the notes Obsidian makes itself, with its name ready to be typed. */
  private newIn(wanted: string): Promise<void> {
    return this.make(`note in ${wanted}`, async () => {
      const folder = this.asWritten(wanted);
      if (folder !== "") await this.ensureFolder(folder);
      const free = (n: number): string => {
        const path = normalizePath(`${folder}/Untitled${n > 0 ? ` ${n}` : ""}.md`);
        return this.app.vault.getAbstractFileByPath(path) ? free(n + 1) : path;
      };
      const file = await this.createFresh(free(0), "");
      await this.app.workspace
        .getLeaf(false)
        .openFile(file, { state: { mode: "source" }, eState: { rename: "all" } });
    });
  }

  /** Always asks, even with one type: this changes a note that is already there. */
  private turnInto(file: TFile): void {
    const become = async (type: VaultType) => {
      const editors = await this.saveEditorsOf(file);
      const result = await this.store.turnInto(file, type);
      if (!result.ok) new Notice(result.message);
      else await this.open(editors[0] ?? this.app.workspace.getLeaf(false), file.path, PAGE_VIEW);
    };
    this.pickType(`Turn “${file.basename}” into a…`, (type) => void become(type), {
      label: nounOf,
      always: true,
    });
  }

  private async openCategory(category: string, pane: PaneType | boolean): Promise<void> {
    await this.app.workspace
      .getLeaf(pane)
      .setViewState({ type: CATEGORY_VIEW, state: { category }, active: true });
  }

  private async openOther(pane: PaneType | boolean, folder = "", category = ""): Promise<void> {
    await this.app.workspace
      .getLeaf(pane)
      .setViewState({ type: OTHER_VIEW, state: { folder, category }, active: true });
  }

  private async openJournal(pane: PaneType | boolean): Promise<void> {
    await this.app.workspace.getLeaf(pane).setViewState({ type: JOURNAL_VIEW, active: true });
  }

  /** Obsidian makes only today's note when asked to, and its `{{date}}` is always today's. */
  private openDay(date: string): Promise<void> {
    return this.make(`day ${date}`, async () => {
      const day = await this.store.newDay(date);
      if (!day) {
        new Notice("Turn on Daily notes in Obsidian’s settings, under Core plugins.");
        return;
      }
      let file = this.app.vault.getFileByPath(day.path);
      if (!file) {
        const folder = day.path.slice(0, Math.max(0, day.path.lastIndexOf("/")));
        if (folder) await this.ensureFolder(folder);
        file = await this.createFresh(day.path, day.text);
      }
      this.host().write(file, false);
    });
  }

  /** The person's own hotkey for a command, or Obsidian's. Its API doesn't have this, so it may go. */
  private keysOf(id: string): string {
    const { hotkeyManager } = this.app as unknown as {
      hotkeyManager?: { printHotkeyForCommand?: (id: string) => string };
    };
    return hotkeyManager?.printHotkeyForCommand?.(id) ?? "";
  }

  /** One of Obsidian's own commands. `turnOn`: what to do when its core plugin is off. */
  private command(id: string, turnOn: string): void {
    const { commands } = this.app as unknown as {
      commands?: { executeCommandById?: (id: string) => boolean };
    };
    if (!commands?.executeCommandById?.(id))
      new Notice(`${turnOn} in Obsidian’s settings, under Core plugins.`);
  }

  /** They are at the top of the Inbox, which is there for them also without a folder. */
  private async openSuggestions(pane: PaneType | boolean = false): Promise<void> {
    const leaf = this.app.workspace.getLeaf(pane);
    await leaf.setViewState({ ...this.inboxState(), active: true });
    // The Inbox can be open already, and further down.
    if (leaf.view instanceof OtherView) leaf.view.contentEl.scrollTop = 0;
  }

  private inboxState(): ViewState {
    return { type: OTHER_VIEW, state: { folder: this.store.inboxFolder() ?? INBOX, category: "" } };
  }

  private async openHome(pane: PaneType | boolean): Promise<void> {
    await this.app.workspace.getLeaf(pane).setViewState({ type: HOME_VIEW, active: true });
  }

  private async ensureFolder(path: string): Promise<void> {
    if (!this.app.vault.getAbstractFileByPath(path)) await this.app.vault.createFolder(path);
  }

  /** One at a time for each `what`; says so when it can't be done. */
  private async make(what: string, run: () => Promise<void>): Promise<void> {
    if (this.making.has(what)) return;
    this.making.add(what);
    try {
      await run();
    } catch (error) {
      new Notice(`That didn’t work: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.making.delete(what);
    }
  }

  private openCollection(type: VaultType, pane: PaneType | boolean): Promise<void> {
    return this.make(`base ${type.id}`, () => this.openBase(type, pane));
  }

  private newNote(type: VaultType): Promise<void> {
    return this.make(`note ${type.id}`, () => this.createNote(type));
  }

  /** The type's base (cards, and a table of the same notes), made the first time it is opened. */
  private async openBase(type: VaultType, pane: PaneType | boolean): Promise<void> {
    const folder = normalizePath(type.folder);
    const path = this.basePath(type);
    let file = this.app.vault.getAbstractFileByPath(path);
    if (!file) {
      await this.ensureFolder(folder);
      file = await this.app.vault.create(path, baseFileText(type, CARDS_VIEW));
    }
    if (file instanceof TFile) await this.app.workspace.getLeaf(pane).openFile(file);
  }

  private async pick(type: VaultType, from?: readonly ViewRecord[]): Promise<void> {
    const spec = type.view.collection.browse;
    if (!spec) return;
    let records = from;
    if (!records) {
      const all = this.store.collections().find((c) => c.type.id === type.id);
      const notes = await this.store.readAll([...(all?.files ?? []), ...(all?.archived ?? [])]);
      const state = currentBrowse(spec, this.browse.get(type.id));
      records = narrow(
        inView(
          notes.map((n) => n.record),
          state.archived,
        ),
        spec,
        state,
      );
      // On a note's own page the only one left is that note.
      const open = this.activeNote()?.file.path;
      if (records.every((r) => r.id === open)) {
        new Notice(`There is no other ${type.noun} among those chosen in ${type.name}.`);
        return;
      }
      this.picked = open ?? this.picked;
    }
    const next = pickOne(records, this.picked);
    if (!next) return;
    this.picked = next.id;
    await this.open(this.app.workspace.getLeaf(false), next.id, PAGE_VIEW);
  }

  /** A new note by this name, not opened: the person is writing in another. The one that is there, if any. */
  private async noteNamed(type: VaultType, name: string): Promise<TFile | null> {
    const folder = this.asWritten(normalizePath(type.folder));
    const path = normalizePath(`${folder}/${name}.md`);
    await this.make(`note ${path}`, async () => {
      if (this.app.vault.getAbstractFileByPath(path)) return;
      await this.ensureFolder(folder);
      await this.createFresh(path, newNoteText(type));
      new Notice(`Made “${name}” in ${type.name}`);
    });
    return this.app.vault.getFileByPath(path);
  }

  /** Names such as "Untitled" come back: the pin of a deleted note is not for the next one by its name. */
  private async createFresh(path: string, text: string): Promise<TFile> {
    const { sidebar } = this.settings;
    if (isPinned(sidebar, path)) await this.arrangeSidebar(pinToggled(sidebar, path));
    return this.app.vault.create(path, text);
  }

  private async createNote(type: VaultType): Promise<void> {
    const folder = this.asWritten(normalizePath(type.folder));
    await this.ensureFolder(folder);
    const free = (n: number): string => {
      const path = normalizePath(`${folder}/New ${type.noun}${n > 1 ? ` ${n}` : ""}.md`);
      return this.app.vault.getAbstractFileByPath(path) ? free(n + 1) : path;
    };
    const file = await this.createFresh(free(1), newNoteText(type));
    await this.open(this.app.workspace.getLeaf(false), file.path, "markdown");
  }
}

/** "recipe" → "Recipe". */
const nounOf = ({ noun }: VaultType) => noun.charAt(0).toUpperCase() + noun.slice(1);

interface Choice {
  name: string;
  /** What tells it from others of its name: a noun alone can be unclear ("Title"). */
  beside: string | null;
  choose: () => void;
}

const typeChoice = (
  type: VaultType,
  then: (type: VaultType) => void,
  label: (type: VaultType) => string,
): Choice => ({
  name: label(type),
  beside: label(type) === type.name ? null : type.name,
  choose: () => then(type),
});

class Picker extends FuzzySuggestModal<Choice> {
  constructor(
    app: App,
    placeholder: string,
    private choices: Choice[],
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }
  getItems(): Choice[] {
    return this.choices;
  }
  getItemText({ name }: Choice): string {
    return name;
  }
  override renderSuggestion(match: FuzzyMatch<Choice>, el: HTMLElement): void {
    super.renderSuggestion(match, el);
    const { beside } = match.item;
    if (beside) el.createSpan({ text: beside, cls: "kibako-picker-collection" });
  }
  onChooseItem({ choose }: Choice): void {
    choose();
  }
}

class KibakoSettings extends PluginSettingTab {
  /** Saving draws everything again, so typed text is saved once the person pauses. */
  private saveFolders = debounce(
    (text: string) =>
      this.plugin.saveSettings({ hiddenFolders: text.split("\n").filter((f) => f.trim() !== "") }),
    600,
    true,
  );

  constructor(private plugin: KibakoPlugin) {
    super(plugin.app, plugin);
  }
  override hide(): void {
    void this.saveFolders.run();
    super.hide();
  }
  override display(): void {
    const { containerEl, plugin } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("Open Kibako notes as pages")
      .setDesc("Off: they open as markdown, with a button to show the page.")
      .addToggle((t) =>
        t
          .setValue(plugin.settings.openAsPage)
          .onChange((openAsPage) => void plugin.saveSettings({ openAsPage })),
      );
    new Setting(containerEl)
      .setName("Start at Home")
      .setDesc("On: Home opens with the vault. Off: your tabs stay as you left them.")
      .addToggle((t) =>
        t
          .setValue(plugin.settings.startAtHome)
          .onChange((startAtHome) => void plugin.saveSettings({ startAtHome })),
      );
    new Setting(containerEl)
      .setName("Link notes with @")
      .setDesc("Type @ and a name in any note to choose who or what it is. It becomes an ordinary link.")
      .addToggle((t) =>
        t
          .setValue(plugin.settings.linkWithAt)
          .onChange((linkWithAt) => void plugin.saveSettings({ linkWithAt })),
      );
    new Setting(containerEl).setName("Look").setHeading();
    new Setting(containerEl)
      .setName("Use my theme's colours")
      .setDesc("Off: cards, pages and the editor have Kibako's own paper colours, light and dark.")
      .addToggle((t) =>
        t
          .setValue(plugin.settings.matchTheme)
          .onChange((matchTheme) => void plugin.saveSettings({ matchTheme })),
      );
    new Setting(containerEl)
      .setName("Hide Obsidian's sidebar tabs")
      .setDesc(
        "On: the icons for files, search, bookmarks and Kibako at the top of the left sidebar are hidden. They come back while search or bookmarks is open there.",
      )
      .addToggle((t) =>
        t.setValue(plugin.settings.hideTabs).onChange((hideTabs) => void plugin.saveSettings({ hideTabs })),
      );
    new Setting(containerEl)
      .setName("Collections")
      .setDesc(
        "Layout, card size, row spacing and what each note shows are chosen for each collection, under Display at the top of its page.",
      );
    new Setting(containerEl).setName("Other notes").setHeading();
    new Setting(containerEl)
      .setName("Folders to hide")
      .setDesc(
        "One per line. Kibako doesn’t list notes without a type from these folders, and Kibako AI can’t find them. Your templates folder is always left out.",
      )
      .addTextArea((t) =>
        t
          .setPlaceholder("archive")
          .setValue(plugin.settings.hiddenFolders.join("\n"))
          .onChange((text) => void this.saveFolders(text)),
      );
    if (!Platform.isDesktopApp) return;
    new Setting(containerEl).setName("Kibako AI").setHeading();
    new Setting(containerEl)
      .setName("Use all notes")
      .setDesc(
        "On: it can also find, read and add to notes without a type, such as days of your journal, except your scratchpad, your templates and the folders to hide above. Off: it gets those only when you add or share them. This counts from your next question.",
      )
      .addToggle((t) =>
        t
          .setValue(plugin.settings.askAllNotes)
          .onChange((askAllNotes) => void plugin.saveSettings({ askAllNotes })),
      );
    new Setting(containerEl)
      .setName("Change notes directly")
      .setDesc(
        "On: Claude changes and archives notes without asking you first. Kibako can’t undo that, so keep a backup. Deletions, pictures from the web, memories that go with every chat and notes with properties that can’t be read still wait for you, and so does anything you ask it to suggest first. Off: only what it adds is saved at once. This counts from your next question.",
      )
      .addToggle((t) =>
        t
          .setValue(plugin.settings.askDirect)
          .onChange((askDirect) => void plugin.saveSettings({ askDirect })),
      );
    new Setting(containerEl)
      .setName("Web access")
      .setDesc(
        "Claude can search the web and open pages to answer you. The words of a search go to a search engine. This counts in every chat, unless you turned it on or off there with the + in the box.",
      )
      .addToggle((t) =>
        t.setValue(plugin.settings.askWeb).onChange((askWeb) => void plugin.usePowers({ askWeb })),
      );
    new Setting(containerEl)
      .setName("Subagents")
      .setDesc(
        "For a large question, Claude can start helpers that each look into a part of it. They use more of your Claude plan. This too can be changed in one chat.",
      )
      .addToggle((t) =>
        t
          .setValue(plugin.settings.askSubagents)
          .onChange((askSubagents) => void plugin.usePowers({ askSubagents })),
      );
    new Setting(containerEl)
      .setName("Keep chats")
      .setDesc(
        "On: you can go back to your last 100 chats, and each note’s last chat is there when you open the note again, also after Obsidian was closed. They are kept on this computer, outside your vault. Off: nothing more is kept, also not what you add to an earlier chat. Chats from before stay until you delete them.",
      )
      .addToggle((t) =>
        t.setValue(plugin.settings.keepChats).onChange((keep) => void plugin.keepChats(keep)),
      );
    new Setting(containerEl)
      .setName("Delete all chats")
      .setDesc("Also Claude Code’s own records of them. What was saved in your notes stays.")
      .addButton((b) => b.setButtonText("Delete all").onClick(() => plugin.deleteChats()));
    new Setting(containerEl)
      .setName("Claude Code")
      .setDesc(
        "Kibako AI runs the Claude Code on this computer, with your account. Fill this in only when Kibako can’t find it.",
      )
      .addText((t) =>
        t
          .setPlaceholder("Found by itself")
          .setValue(plugin.programPath(CLAUDE_PATH))
          .onChange((text) => this.app.saveLocalStorage(CLAUDE_PATH, text.trim() || null)),
      );
    new Setting(containerEl)
      .setName("Node")
      .setDesc("What Kibako’s note tools run on.")
      .addText((t) =>
        t
          .setPlaceholder("Found by itself")
          .setValue(plugin.programPath(NODE_PATH))
          .onChange((text) => this.app.saveLocalStorage(NODE_PATH, text.trim() || null)),
      );
  }
}
