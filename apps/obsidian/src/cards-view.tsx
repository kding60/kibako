import type { VaultType } from "@core/vault";
import { isPlain, LOOK_KEYS, type Look, PLAIN_LOOK, readLook, savedLook } from "@core/vault/view";
import {
  type BasesAllOptions,
  BasesView,
  type BasesViewConfig,
  type QueryController,
  type TFile,
} from "obsidian";
import { createRoot, type Root as ReactRoot } from "react-dom/client";
import { listOf, NoteList, SHOWN } from "./other-view.tsx";
import { Redraw } from "./redraw.ts";
import type { LoadedNote } from "./store.ts";
import { type CardGroup, Collection, type Host, Root } from "./ui.tsx";

export const CARDS_VIEW = "kibako-cards";

/**
 * The same choices as "Display" on a collection's page, in Obsidian's own menu for a view: there they are also at
 * hand for a base inside a note, which has no page of ours around it.
 */
export const cardsOptions = (config: BasesViewConfig): BasesAllOptions[] => [
  {
    type: "dropdown",
    key: LOOK_KEYS.layout,
    displayName: "Layout",
    default: "usual",
    options: { usual: "The type’s own", cards: "Cards", list: "List", table: "Table, if the type has one" },
  },
  {
    type: "dropdown",
    key: LOOK_KEYS.size,
    displayName: "Card size",
    default: "medium",
    options: { small: "Small", medium: "Medium", large: "Large" },
    shouldHide: () => ["list", "table"].includes(String(config.get(LOOK_KEYS.layout))),
  },
  {
    type: "dropdown",
    key: LOOK_KEYS.compact,
    displayName: "Rows of a list or table",
    default: "roomy",
    options: { roomy: "Roomy", compact: "Compact" },
    shouldHide: () => config.get(LOOK_KEYS.layout) === "cards",
  },
  { type: "toggle", key: LOOK_KEYS.pictures, displayName: "Pictures", default: true },
];

/** The card grid as a view of an Obsidian base: the base filters, sorts and groups; this draws. */
export class KibakoCardsView extends BasesView {
  readonly type = CARDS_VIEW;
  private root: ReactRoot;
  readonly redraw = new Redraw();
  private look: Look = PLAIN_LOOK;
  /** The person asked for every ordinary note under the cards, not only the latest. */
  private allNotes = false;
  /** The ordinary notes in the type's folder. Kept while the vault is as it was: a search draws on every key. */
  private beside: TFile[] | null = null;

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
    this.redraw.stop();
    this.root.unmount();
  }

  onDataUpdated(): void {
    void this.draw();
  }

  /** The same object while nothing in it changed, so that no card is drawn again for it. */
  private readLook(): Look {
    const next = readLook((key) => this.config.get(key));
    if (isPlain(next)) this.look = PLAIN_LOOK;
    else if (JSON.stringify(next) !== JSON.stringify(this.look)) this.look = next;
    return this.look;
  }

  private saveLook(look: Look): void {
    for (const [key, value] of Object.entries(savedLook(look)))
      if ((this.config.get(key) ?? null) !== value) this.config.set(key, value);
    void this.draw();
  }

  /** For when something in the vault or the settings changed. */
  async refresh(): Promise<void> {
    this.beside = null;
    await this.draw();
  }

  private async draw(): Promise<void> {
    const host = this.host();
    const newest = host.store.ready ? this.redraw.start(this.parent) : null;
    if (!newest) return;
    let skipped = 0;
    const groups: CardGroup[] = [];
    for (const group of this.data?.groupedData ?? []) {
      const read = await Promise.all(group.entries.map((entry) => host.store.read(entry.file)));
      const notes = read.filter((n): n is LoadedNote => n !== null && n.type !== null);
      skipped += read.length - notes.length;
      groups.push({ heading: group.hasKey() ? String(group.key) : null, notes });
    }
    const own = this.ownType(this.parent);
    if (own) this.beside ??= host.store.notesBeside(own);
    const beside = (own && this.beside) || [];
    const list = await listOf(host.store, beside, SHOWN, this.allNotes);
    if (!newest()) return;
    this.root.render(
      <Root host={host} path="">
        <Collection
          host={host}
          groups={groups}
          skipped={skipped}
          own={own}
          look={this.readLook()}
          onLook={(look) => this.saveLook(look)}
        >
          {beside.length > 0 ? (
            <NoteList
              host={host}
              title="Notes"
              list={list}
              showAll={() => {
                this.allNotes = true;
                void this.draw();
              }}
            />
          ) : null}
        </Collection>
      </Root>,
    );
  }
}
