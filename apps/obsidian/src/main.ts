import { newNoteText, type VaultType } from "@core/vault";
import {
  debounce,
  FuzzySuggestModal,
  Keymap,
  type MarkdownView,
  Notice,
  normalizePath,
  type PaneType,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  type ViewState,
  WorkspaceLeaf,
} from "obsidian";
import { baseFileText } from "./base-file.ts";
import { CARDS_VIEW, KibakoCardsView } from "./cards-view.tsx";
import { HOME_VIEW, HomeView } from "./home-view.tsx";
import { addKibakoIcon, KIBAKO_ICON } from "./icon.tsx";
import { PAGE_VIEW, PageView } from "./page-view.tsx";
import { ReactView } from "./react-view.tsx";
import { addSidebarSwitch, focusSidebarSwitch, type SidebarKind } from "./sidebar-switch.ts";
import { SIDEBAR_VIEW, SidebarView } from "./sidebar-view.tsx";
import { Store } from "./store.ts";
import { SUGGESTIONS_VIEW, SuggestionsView } from "./suggestions-view.tsx";
import type { Host } from "./ui.tsx";

interface Settings {
  /** Open Kibako notes as pages rather than markdown. */
  openAsPage: boolean;
  /** Take colours from the Obsidian theme instead of Kibako's paper. */
  matchTheme: boolean;
  /** Go to Home whenever the vault opens. Without it, Home shows only when no tab is open. */
  startAtHome: boolean;
  /** The Kibako sidebar and Home have been shown once; after that the person's own choice stays. */
  welcomed: boolean;
}

const DEFAULTS: Settings = { openAsPage: true, matchTheme: false, startAtHome: false, welcomed: false };
const FOLDERS_VIEW = "file-explorer";
/** The panes that are not about one file. */
const OWN_VIEWS = [HOME_VIEW, SUGGESTIONS_VIEW, SIDEBAR_VIEW];

export default class KibakoPlugin extends Plugin {
  override settings: Settings = DEFAULTS;
  private store!: Store;
  private bases = new Set<KibakoCardsView>();
  /** Panes where the person asked for the markdown of this note. */
  private editing = new WeakMap<WorkspaceLeaf, string>();
  private waiting: HTMLElement | null = null;
  private editButtons = new WeakMap<MarkdownView, HTMLElement>();

  override async onload(): Promise<void> {
    this.settings = { ...DEFAULTS, ...((await this.loadData()) as Partial<Settings> | null) };
    this.store = new Store(this.app);
    const host = () => this.host();
    addKibakoIcon();

    this.registerView(HOME_VIEW, (leaf) => new HomeView(leaf, host));
    this.registerView(SIDEBAR_VIEW, (leaf) => new SidebarView(leaf, host));
    this.registerView(PAGE_VIEW, (leaf) => new PageView(leaf, host));
    this.registerView(SUGGESTIONS_VIEW, (leaf) => new SuggestionsView(leaf, host));
    this.registerBasesView(CARDS_VIEW, {
      name: "Kibako cards",
      icon: "gallery-vertical-end",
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
    this.openNotesAsPages();
    this.addCommands();
    this.addSettingTab(new KibakoSettings(this));
    this.waiting = this.addStatusBarItem();
    this.waiting.addClass("mod-clickable");
    this.waiting.hide();
    this.registerDomEvent(this.waiting, "click", () => void this.openSuggestions());

    this.app.workspace.onLayoutReady(async () => {
      await Promise.all([this.store.loadTypes(), this.store.loadSuggestions()]);
      await this.refresh();
      this.watch();
      await this.welcome();
    });
    this.register(() => {
      document.body.removeClass("kibako-rail");
      for (const el of Array.from(document.querySelectorAll(".kibako-switch"))) el.remove();
    });
  }

  private host(): Host {
    return {
      app: this.app,
      store: this.store,
      matchTheme: this.settings.matchTheme,
      openPage: (path, pane) => void this.open(this.app.workspace.getLeaf(pane), path, PAGE_VIEW),
      openMarkdown: (path, line) => void this.openMarkdown(path, line),
      openCollection: (type, pane) => void this.openCollection(type, pane),
      openSuggestions: (pane = false) => void this.openSuggestions(pane),
      openHome: (pane = false) => void this.openHome(pane),
      openSettings: () => {
        // Not in Obsidian's published types, but what its own "Settings" button does.
        const { setting } = this.app as unknown as {
          setting?: { open: () => void; openTabById: (id: string) => void };
        };
        setting?.open();
        setting?.openTabById(this.manifest.id);
      },
      newNote: () => this.pickAndCreate(),
      newNoteOf: (type) => void this.newNote(type),
      current: this.current(),
      railShown: this.app.workspace
        .getLeavesOfType(SIDEBAR_VIEW)
        .some((leaf) => leaf.view.containerEl.isShown() && !this.app.workspace.leftSplit.collapsed),
    };
  }

  /** What the main pane shows, for the sidebar's highlight. The sidebar itself being clicked changes nothing. */
  private current(): string | null {
    const view = this.app.workspace.getMostRecentLeaf()?.view;
    if (!view) return null;
    if (view.getViewType() === HOME_VIEW) return "home";
    if (view.getViewType() === SUGGESTIONS_VIEW) return "suggestions";
    const path = (view as { file?: TFile | null }).file?.path;
    if (!path) return null;
    const type = this.typeOfBase(path) ?? this.store.typeAt(path);
    return type ? `type:${type.id}` : null;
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

  async saveSettings(next: Partial<Settings>): Promise<void> {
    this.settings = { ...this.settings, ...next };
    await this.saveData(this.settings);
    await this.refresh();
  }

  /** Draw every open page and card view again. */
  private async refresh(): Promise<void> {
    const count = this.store.suggestions.length;
    this.waiting?.setText(count === 1 ? "1 suggestion" : `${count} suggestions`);
    this.waiting?.toggle(count > 0);
    await Promise.all([
      ...this.app.workspace
        .getLeavesOfType(PAGE_VIEW)
        .map(({ view }) => (view instanceof PageView ? view.refresh() : undefined)),
      ...[...this.bases].map((view) => view.refresh()),
      this.refreshOwn(),
    ]);
    this.addPageButtons();
    this.addSwitches();
  }

  /** The whole left side takes the rail's colour while the rail is in it. */
  private paintSidebar(): void {
    document.body.toggleClass("kibako-rail", this.host().railShown && !this.settings.matchTheme);
  }

  /** Home, Suggestions and the sidebar: also drawn again when only the person's place has changed. */
  private async refreshOwn(): Promise<void> {
    this.paintSidebar();
    const leaves = OWN_VIEWS.flatMap((type) => this.app.workspace.getLeavesOfType(type));
    await Promise.all(leaves.map(({ view }) => (view instanceof ReactView ? view.refresh() : undefined)));
  }

  private watch(): void {
    const { vault, workspace, metadataCache } = this.app;
    const changed = async (path: string) => {
      if (this.store.isTypeFile(path)) await this.store.loadTypes();
      if (this.store.isSuggestionFile(path)) await this.store.loadSuggestions();
      await this.refresh();
    };
    // Bases redraws when properties change; body edits (a new ingredient) only show up here.
    this.registerEvent(vault.on("modify", (file) => void changed(file.path)));
    const moved = (path: string) => {
      this.store.forgetNotes();
      void changed(path);
    };
    this.registerEvent(vault.on("create", (file) => moved(file.path)));
    this.registerEvent(vault.on("delete", (file) => moved(file.path)));
    this.registerEvent(
      vault.on("rename", (file, old) =>
        moved(this.store.isTypeFile(old) || this.store.isSuggestionFile(old) ? old : file.path),
      ),
    );
    const placed = debounce(() => {
      this.addPageButtons();
      this.addSwitches();
      void this.refreshOwn();
    }, 50);
    this.registerEvent(workspace.on("layout-change", placed));
    this.registerEvent(workspace.on("active-leaf-change", placed));
    this.registerEvent(workspace.on("file-open", placed));
    // A new note's type is known only once Obsidian has indexed it.
    this.registerEvent(metadataCache.on("changed", placed));
    this.registerEvent(metadataCache.on("resolved", placed));
  }

  // ---- The left sidebar ----

  private addSwitches(): void {
    const { workspace } = this.app;
    for (const [type, kind] of [
      [SIDEBAR_VIEW, "kibako"],
      [FOLDERS_VIEW, "folders"],
    ] as const) {
      for (const leaf of workspace.getLeavesOfType(type))
        addSidebarSwitch(leaf.view.containerEl, kind, (to) => void this.showSidebar(to));
    }
  }

  private async showSidebar(kind: SidebarKind): Promise<void> {
    const type = kind === "kibako" ? SIDEBAR_VIEW : FOLDERS_VIEW;
    const leaf = await this.app.workspace.ensureSideLeaf(type, "left", { active: false, reveal: true });
    this.addSwitches();
    focusSidebarSwitch(leaf.view.containerEl);
  }

  private async toggleSidebar(): Promise<void> {
    await this.showSidebar(this.host().railShown ? "folders" : "kibako");
  }

  /** The first time: show the sidebar and Home. Later: leave the workspace as it was left. */
  private async welcome(): Promise<void> {
    const first = !this.settings.welcomed;
    if (first) {
      await this.app.workspace.ensureSideLeaf(SIDEBAR_VIEW, "left", { active: false, reveal: true });
      await this.saveSettings({ welcomed: true });
    }
    let nothingOpen = true;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (leaf.view.getViewType() !== "empty") nothingOpen = false;
    });
    if (nothingOpen) await this.openHome(false);
    else if (first || this.settings.startAtHome) {
      const open = this.app.workspace.getLeavesOfType(HOME_VIEW)[0];
      if (open) await this.app.workspace.revealLeaf(open);
      else await this.openHome("tab");
    }
  }

  // ---- Opening notes ----

  /**
   * Obsidian has no hook for "open this markdown file in my view", so, like other plugins that draw
   * markdown their own way, this answers the request for a markdown view of a Kibako note with its page.
   */
  private openNotesAsPages(): void {
    const plugin = this;
    const original = WorkspaceLeaf.prototype.setViewState;
    const patched = function (this: WorkspaceLeaf, state: ViewState, eState?: unknown) {
      const path = state.type === "markdown" ? state.state?.file : undefined;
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
      if (WorkspaceLeaf.prototype.setViewState === patched) WorkspaceLeaf.prototype.setViewState = original;
    });
  }

  private isKibakoNote(path: string): boolean {
    const file = this.app.vault.getAbstractFileByPath(path);
    const id = file instanceof TFile ? this.store.typeIdOf(file) : null;
    return id !== null && this.store.types.has(id);
  }

  private async open(leaf: WorkspaceLeaf, path: string, type: string, eState?: unknown): Promise<void> {
    if (type === "markdown") this.editing.set(leaf, path);
    else this.editing.delete(leaf);
    await leaf.setViewState({ type, state: { file: path }, active: true }, eState);
  }

  private async openMarkdown(path: string, line?: number): Promise<void> {
    const showing = this.app.workspace
      .getLeavesOfType(PAGE_VIEW)
      .find((leaf) => leaf.view instanceof PageView && leaf.view.file?.path === path);
    const leaf = showing ?? this.app.workspace.getLeaf(false);
    await this.open(leaf, path, "markdown", line === undefined ? undefined : { line: line - 1 });
  }

  /** Markdown panes of Kibako notes get a button back to the page. */
  private addPageButtons(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as MarkdownView;
      if (!view.file || typeof view.addAction !== "function") continue;
      const wanted = this.isKibakoNote(view.file.path);
      const button = this.editButtons.get(view);
      if (button) button.toggle(wanted);
      else if (wanted) {
        const added = view.addAction("book-open-text", "Show as page", () => {
          if (view.file) void this.open(view.leaf, view.file.path, PAGE_VIEW);
        });
        this.editButtons.set(view, added);
        this.register(() => added.remove());
      }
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
    this.addCommand({ id: "new-note", name: "New note", callback: () => this.pickAndCreate() });
    this.addCommand({
      id: "review-suggestions",
      name: "Review suggestions",
      callback: () => void this.openSuggestions(),
    });
    this.addCommand({
      id: "toggle-page",
      name: "Switch between page and markdown",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const leaf = this.app.workspace.getMostRecentLeaf();
        if (!file || !leaf || !this.isKibakoNote(file.path)) return false;
        if (!checking) {
          void this.open(leaf, file.path, leaf.view instanceof PageView ? "markdown" : PAGE_VIEW);
        }
        return true;
      },
    });
  }

  private pickType(
    placeholder: string,
    then: (type: VaultType) => void,
    label = (type: VaultType) => type.name,
  ): void {
    const types = [...this.store.types.values()].sort((a, b) => a.name.localeCompare(b.name));
    if (types.length === 0) new Notice("There are no types yet. Add one to the _types folder.");
    else if (types.length === 1 && types[0]) then(types[0]);
    else new TypePicker(this, types, placeholder, then, label).open();
  }

  private pickAndCreate(): void {
    const noun = ({ noun }: VaultType) => noun.charAt(0).toUpperCase() + noun.slice(1);
    this.pickType("A new what?", (type) => void this.newNote(type), noun);
  }

  private async openSuggestions(pane: PaneType | boolean = false): Promise<void> {
    await this.app.workspace.getLeaf(pane).setViewState({ type: SUGGESTIONS_VIEW, active: true });
  }

  private async openHome(pane: PaneType | boolean): Promise<void> {
    await this.app.workspace.getLeaf(pane).setViewState({ type: HOME_VIEW, active: true });
  }

  private async ensureFolder(path: string): Promise<void> {
    if (!this.app.vault.getAbstractFileByPath(path)) await this.app.vault.createFolder(path);
  }

  /** The type's base (cards, and a table of the same notes), made the first time it is opened. */
  private async openCollection(type: VaultType, pane: PaneType | boolean): Promise<void> {
    const folder = normalizePath(type.folder);
    const path = this.basePath(type);
    let file = this.app.vault.getAbstractFileByPath(path);
    if (!file) {
      await this.ensureFolder(folder);
      file = await this.app.vault.create(path, baseFileText(type, CARDS_VIEW));
    }
    if (file instanceof TFile) await this.app.workspace.getLeaf(pane).openFile(file);
  }

  private async newNote(type: VaultType): Promise<void> {
    const folder = normalizePath(type.folder);
    await this.ensureFolder(folder);
    const free = (n: number): string => {
      const path = normalizePath(`${folder}/New ${type.noun}${n > 1 ? ` ${n}` : ""}.md`);
      return this.app.vault.getAbstractFileByPath(path) ? free(n + 1) : path;
    };
    const file = await this.app.vault.create(free(1), newNoteText(type));
    await this.open(this.app.workspace.getLeaf(false), file.path, "markdown");
  }
}

class TypePicker extends FuzzySuggestModal<VaultType> {
  constructor(
    plugin: KibakoPlugin,
    private types: VaultType[],
    placeholder: string,
    private then: (type: VaultType) => void,
    private label: (type: VaultType) => string,
  ) {
    super(plugin.app);
    this.setPlaceholder(placeholder);
  }
  getItems(): VaultType[] {
    return this.types;
  }
  getItemText(type: VaultType): string {
    return this.label(type);
  }
  onChooseItem(type: VaultType): void {
    this.then(type);
  }
}

class KibakoSettings extends PluginSettingTab {
  constructor(private plugin: KibakoPlugin) {
    super(plugin.app, plugin);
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
      .setName("Use my theme's colours")
      .setDesc("Off: cards and pages keep Kibako's own paper colours, light and dark.")
      .addToggle((t) =>
        t
          .setValue(plugin.settings.matchTheme)
          .onChange((matchTheme) => void plugin.saveSettings({ matchTheme })),
      );
  }
}
