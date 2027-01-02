// Which chat of Kibako AI the panel shows. Each page has its own, so that what is said about one is not mixed with
// what is said about another. An answer goes on being written while the person looks at another page.
import { Asking, type Vault } from "./asking.ts";
import type { Kept } from "./history.ts";
import type { OpenNow } from "./open-now.ts";
import { Shelf } from "./shelf.ts";

/** So many programs wait for the next question in their chat. Others are started again when they are needed. */
const MOST_WAITING = 3;
/** So long after a link in a chat was pressed, a page that opens is taken for the one it leads to. */
const FOLLOWING = 2000;

export class Chats {
  readonly shelf: Shelf;
  /** All that were opened since the plugin started, by their id: a chat is never there twice. */
  private opened = new Map<string, Asking>();
  /** The chat of each page that was looked at since the plugin started; null is for what is no page, such as Home. */
  private own = new Map<string | null, Asking>();
  private page: string | null = null;
  private title: string | null = null;
  private now: Asking;
  /** Changes with the page, and not with another chat about the same one. */
  visit = 0;
  /** Those that were shown, the last one first. */
  private seen: Asking[] = [];
  private following = 0;
  private isRestored = false;

  constructor(private vault: Vault) {
    this.shelf = new Shelf(vault);
    this.page = vault.openNow()?.path ?? null;
    this.now = this.ownOf(this.page);
    this.seen = [this.now];
  }

  onChange = (listener: () => void): (() => void) => this.shelf.onChange(listener);
  /** The one in the panel. */
  get shown(): Asking {
    return this.now;
  }
  get past(): readonly Kept[] {
    return this.shelf.past;
  }
  get keeps(): boolean {
    return this.vault.keeps();
  }
  /** What is open has a chat of its own, and this is another: by its name. */
  get elsewhere(): { to: string | null } | null {
    return this.now.page === this.page ? null : { to: this.title };
  }
  /** The ids of those that are being answered, which is the same until that changes. */
  get answering(): string {
    return [...this.opened.keys()].filter((id) => this.isAnswering(id)).join(" ");
  }
  isAnswering(id: string): boolean {
    return this.opened.get(id)?.chat.answering === true;
  }

  private make(page: string | null, kept?: Kept): Asking {
    const open = kept && this.opened.get(kept.id);
    if (open) return open;
    const made = new Asking(this.vault, this.shelf, page, () => this.rest(), kept);
    this.opened.set(made.id, made);
    return made;
  }
  private ownOf(page: string | null): Asking {
    const own = this.own.get(page) ?? this.make(page, this.shelf.lastOf(page));
    this.own.set(page, own);
    return own;
  }
  private show(chat: Asking): void {
    this.now = chat;
    this.seen = [chat, ...this.seen.filter((one) => one !== chat)];
    this.rest();
    this.shelf.tell();
  }
  /** Nothing is said in most of the chats that are open: their programs need not run. */
  private rest(): void {
    const idle = this.seen.filter((one) => one !== this.now && one.chat.isStarted && !one.chat.answering);
    for (const one of idle.slice(MOST_WAITING - 1)) one.close();
  }

  /** The person looks at this now. */
  goTo(open: OpenNow | null): void {
    const page = open?.path ?? null;
    this.title = open?.title ?? null;
    if (page === this.page) return;
    this.page = page;
    const isFollowed = Date.now() < this.following;
    // A new tab is empty at first.
    if (page !== null) this.following = 0;
    // They read on in the chat that led them here.
    if (isFollowed) {
      this.shelf.tell();
      return;
    }
    this.visit += 1;
    this.show(this.ownOf(page));
  }
  /** A link in the chat was pressed. */
  follow(): void {
    this.following = Date.now() + FOLLOWING;
  }
  /** From a chat about something else to the one of what is open. What is being answered goes on. */
  showOwn(): void {
    this.show(this.ownOf(this.page));
  }

  /** A new chat. The one before stays kept. */
  startAnew(): void {
    this.replace(this.make(this.page));
  }
  /** Another chat in the place of this one, which stays kept. */
  open(id: string): void {
    const kept = this.shelf.find(id);
    if (kept && id !== this.now.id) this.replace(this.make(null, kept));
  }
  /** What is in the box stays there, unless something is in that of the other. */
  private replace(next: Asking): void {
    this.now.leave();
    next.takeDraft(this.now);
    this.setOwn(next);
    this.show(next);
  }
  /** From now on this is the one that its page shows. */
  private setOwn(next: Asking): void {
    const before = this.own.get(next.page);
    if (before && before !== next && before.chat.shown().length === 0) {
      next.takeDraft(before);
      // Nobody could find what is in its box, as it is in no list: the page keeps it, and the other is in the list.
      if (!before.isBlank && next.chat.shown().length > 0) return;
      this.opened.delete(before.id);
    }
    this.own.set(next.page, next);
  }

  /** Those chats, and Claude Code's records of them. What was removed, to put it back. */
  remove(ids: readonly string[]): Kept[] {
    for (const id of ids) {
      const one = this.opened.get(id);
      if (!one) continue;
      // Before its record is removed, or it would write some more of it.
      one.leave();
      one.isGone = true;
      this.opened.delete(id);
      this.seen = this.seen.filter((other) => other !== one);
      if (this.own.get(one.page) === one) this.own.delete(one.page);
    }
    const gone = this.shelf.remove(ids);
    if (this.now.isGone) {
      const next = this.own.get(this.page) ?? this.make(this.page);
      next.takeDraft(this.now);
      this.setOwn(next);
      this.show(next);
    }
    return gone;
  }
  putBack(chats: readonly Kept[]): void {
    this.shelf.putBack(chats);
  }

  /** Reads what was kept, and opens the last chat of what is open. */
  async restore(): Promise<void> {
    await this.shelf.restore();
    if (this.isRestored) return;
    this.isRestored = true;
    for (const [page, one] of [...this.own]) {
      const last = this.shelf.lastOf(page);
      // Unless the person was faster.
      if (!last || one.chat.shown().length > 0) continue;
      const next = this.make(page, last);
      next.takeDraft(one);
      one.close();
      this.setOwn(next);
      if (one === this.now) this.show(next);
    }
  }

  /** The person wants chats kept from now on, or no longer. What is kept already stays. */
  keepsChanged(): void {
    for (const one of this.opened.values()) one.keepsChanged();
    this.shelf.tell();
  }
  /** The person lets it have other notes than before. */
  reachChanged(): void {
    for (const one of this.opened.values()) one.reachChanged();
  }
  /** What a chat can do in which they chose nothing. */
  powersChanged(): void {
    if (this.shelf.powersChanged()) for (const one of this.opened.values()) one.usualChanged();
  }
  /** What one of them suggested was approved or rejected, in the note itself. */
  decided(suggestion: Parameters<Asking["decided"]>[0], how: "approved" | "rejected"): void {
    for (const one of this.opened.values()) one.decided(suggestion, how);
  }
  /** A note, a folder or a collection was renamed or moved. */
  moved(from: string, to: string): void {
    this.shelf.moved(from, to);
    for (const one of this.opened.values()) one.moved(from, to);
    if (this.page === from) this.page = to;
    const own = this.own.get(from);
    if (!own) return;
    this.own.delete(from);
    // The panel can have been there first.
    const isShown = this.now === this.own.get(to) && this.now.isBlank;
    this.setOwn(own);
    if (isShown) this.show(own);
  }
  close(): void {
    for (const one of this.opened.values()) one.close();
  }
}
