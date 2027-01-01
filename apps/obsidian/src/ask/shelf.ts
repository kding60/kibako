// What all chats of Kibako AI share: those that are kept, what Claude Code can do, and what the person left out.
import { type Model, type Powers, USUAL_MODELS } from "./claude.ts";
import { chatMoved, type History, inOrder, type Kept, MOST, pageOf } from "./history.ts";

/** What the plugin knows that is the same for every chat. */
export interface Keeper {
  history: History;
  /** Whether the person wants chats kept. */
  keeps: () => boolean;
  /** Claude Code's own record of a chat. */
  forget: (session: string) => void;
  /** Those Claude Code named last; null when it never did. */
  models: () => Model[] | null;
  keepModels: (models: Model[]) => void;
  /** What a chat can do in which the person chose nothing else. */
  powers: () => Powers;
}

export class Shelf {
  /** The chats that are kept, newest first, with those that are open. The same array until it changes. */
  past: readonly Kept[] = [];
  /** The same array until Claude Code names others. */
  models: readonly Model[];
  /** What this Claude Code has; null until it has said so. */
  commands: readonly string[] | null = null;
  /** The same object until the settings change. */
  powers: Powers;
  /** What the person pressed to leave out, in whichever chat. */
  leftOut = new Set<string>();
  private listeners = new Set<() => void>();

  constructor(private keeper: Keeper) {
    this.models = keeper.models() ?? USUAL_MODELS;
    this.powers = { ...keeper.powers() };
  }

  onChange = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  tell(): void {
    for (const listener of this.listeners) listener();
  }

  /** Whether the settings say something else than before. */
  powersChanged(): boolean {
    const { web, subagents } = this.keeper.powers();
    if (web === this.powers.web && subagents === this.powers.subagents) return false;
    this.powers = { web, subagents };
    return true;
  }

  can(models: Model[] | null, commands: readonly string[]): void {
    this.commands = commands;
    if (models) {
      this.models = models;
      this.keeper.keepModels(models);
    }
    this.tell();
  }

  async restore(): Promise<void> {
    const all = await this.keeper.history.all();
    this.past = inOrder([...this.past, ...all]);
    this.tell();
  }
  find(id: string): Kept | undefined {
    return this.past.find((chat) => chat.id === id);
  }
  /** The one that was had last about a page, or about none. */
  lastOf(page: string | null): Kept | undefined {
    return this.keeper.keeps() ? this.past.find((chat) => pageOf(chat) === page) : undefined;
  }

  put(chat: Kept): void {
    const before = this.find(chat.id)?.session;
    if (before && before !== chat.session) this.keeper.forget(before);
    const all = inOrder([chat, ...this.past]);
    this.past = all.slice(0, MOST);
    void this.keeper.history.put(chat);
    if (all.length > MOST) this.drop(all.slice(MOST));
    this.tell();
  }
  /** What was removed, to put it back. */
  remove(ids: readonly string[]): Kept[] {
    const gone = this.past.filter(({ id }) => ids.includes(id));
    this.past = this.past.filter((chat) => !gone.includes(chat));
    this.drop(gone);
    this.tell();
    return gone;
  }
  putBack(chats: readonly Kept[]): void {
    const back = chats.map((chat) => ({ ...chat, session: null, isWhole: false }));
    this.past = inOrder([...this.past, ...back]);
    for (const chat of back) void this.keeper.history.put(chat);
    this.tell();
  }
  private drop(chats: readonly Kept[]): void {
    void this.keeper.history.remove(chats.map(({ id }) => id));
    for (const { session } of chats) if (session !== null) this.keeper.forget(session);
  }

  /** A note, a folder or a collection is somewhere else now, and its chats with it. */
  moved(from: string, to: string): void {
    keysMoved(this.leftOut, from, to);
    let isChanged = false;
    const past = this.past.map((chat) => {
      const now = chatMoved(chat, from, to);
      if (now !== chat) {
        isChanged = true;
        void this.keeper.history.put(now);
      }
      return now;
    });
    if (!isChanged) return;
    this.past = past;
    this.tell();
  }
}

/** In what the person shared or left out, which is known by its kind and its path. */
export function keysMoved(keys: Set<string>, from: string, to: string): void {
  for (const key of [...keys]) {
    const at = key.indexOf(":") + 1;
    if (key.slice(at) !== from) continue;
    keys.delete(key);
    keys.add(key.slice(0, at) + to);
  }
}
