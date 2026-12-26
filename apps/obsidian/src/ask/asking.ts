// Kibako AI's chat and what goes along with each question. One for the whole plugin, so that closing the
// panel or moving it to another side does not end the chat.
import { CantAsk, Chat, type Decided, type Suggested } from "./chat.ts";
import { type Connection, type Listener, type Model, USUAL_MODEL, USUAL_MODELS } from "./claude.ts";
import { commandIn } from "./commands.ts";
import { NOTHING_OPEN, type OpenNow } from "./open-now.ts";
import { type Place, placesIn } from "./places.ts";

/** What the plugin knows about the vault. */
export interface Vault {
  openNow: () => OpenNow | null;
  /** What is open in words for the assistant, and how much of it that is, for the person. */
  inWords: (open: OpenNow) => Promise<{ words: string; about: string }>;
  /** The notes and folders that can be added with an @. */
  places: () => Place[];
  /** The same as `inWords`, of one of those. */
  placeInWords: (place: Place) => Promise<{ words: string; about: string }>;
  /** Whether a suggestion is still there to be decided. */
  waits: (file: string) => Promise<boolean>;
  connect: (to: Listener) => Promise<Connection>;
  /** Kept for the next chats too. */
  model: () => string;
  keepModel: (id: string) => void;
  /** Those Claude Code named last; null when it never did. */
  models: () => Model[] | null;
  keepModels: (models: Model[]) => void;
  /** This one can't be had with the person's account. */
  refused: (name: string) => void;
}

const NOTHING = { today: "", open: "", added: new Map<string, string>() };
const aboutAll = (shared: { about: string } | null, added: ReadonlyMap<string, { about: string }>) =>
  [...(shared ? [shared] : []), ...added.values()].map(({ about }) => about).join(", ");

const keyOf = (open: OpenNow) => `${open.kind}:${open.path}`;

export class Asking {
  readonly chat: Chat;
  /** Where the person chose otherwise: a typed note that stays out, or an ordinary one that goes along. */
  private chosen = new Map<string, boolean>();
  /** What the assistant was told last, so that it is not told again with every question. */
  private told = NOTHING;
  /** The places the person has chosen after an @, by the name they have there. */
  private picked = new Map<string, Place>();
  private decisions: string[] = [];
  /** Those that went with the last question. */
  private toldOf: string[] = [];

  private choosing = new Set<() => void>();
  /** The one that answers for certain, while another is asked for. */
  private accepted: string;
  /** What this Claude Code has; null until it has said so. */
  commands: readonly string[] | null = null;

  constructor(private vault: Vault) {
    this.accepted = vault.model();
    this.models = vault.models() ?? USUAL_MODELS;
    this.chat = new Chat(vault.connect, {
      changed: (model, isDone) => {
        if (isDone) this.accepted = model;
        else {
          // Another may have been chosen since.
          if (this.model === model) this.choose(this.accepted);
          vault.refused(this.nameOf(model));
        }
      },
      can: ({ models, commands }) => {
        this.commands = commands;
        if (models) {
          this.models = models;
          vault.keepModels(models);
          // One that is gone from the list since it was chosen.
          if (!models.some(({ id }) => id === this.model))
            this.use((models.find(({ id }) => id === USUAL_MODEL) ?? models[0] ?? { id: USUAL_MODEL }).id);
        }
        this.tell();
      },
    });
  }

  /** The same array until Claude Code names others. */
  models: readonly Model[];
  get model(): string {
    return this.vault.model();
  }
  /** Whether Claude Code has ever said which models there are. */
  get isListed(): boolean {
    return this.models !== USUAL_MODELS;
  }
  /** Starts it for the list; also done when there is none to be had. */
  async listed(): Promise<void> {
    if (this.commands !== null) return;
    const said = new Promise<void>((done) => {
      const stop = this.onModel(() => {
        if (this.commands === null) return;
        stop();
        done();
      });
    });
    await this.chat.warm();
    if (!this.chat.isStarted) return;
    await said;
  }
  nameOf(id: string): string {
    return this.models.find((model) => model.id === id)?.name ?? id;
  }
  onModel = (listener: () => void): (() => void) => {
    this.choosing.add(listener);
    return () => this.choosing.delete(listener);
  };
  /** Also in the middle of a chat, which goes on with what was said. */
  use(model: string): void {
    if (model === this.model) return;
    if (!this.chat.isStarted) this.accepted = model;
    this.choose(model);
    this.chat.use(model);
  }
  private choose(model: string): void {
    this.vault.keepModel(model);
    this.tell();
  }
  private tell(): void {
    for (const listener of this.choosing) listener();
  }

  places(): Place[] {
    return this.vault.places();
  }
  pick(place: Place): void {
    this.picked.set(place.name, place);
  }
  /** Only what was chosen: a name that somebody just writes adds nothing. */
  get known(): Place[] {
    return [...this.picked.values()];
  }

  /** Whether this goes along. An ordinary note, such as a day of the journal, only when the person says so. */
  shares(open: OpenNow): boolean {
    return this.chosen.get(keyOf(open)) ?? open.kind !== "ordinary";
  }

  share(open: OpenNow, along: boolean): void {
    this.chosen.set(keyOf(open), along);
  }

  async ask(asked: string): Promise<void> {
    await this.chat.ask(asked, async (isOn) => {
      const command = commandIn(asked);
      if (command) {
        this.forget();
        // What went with the question before it has been heard.
        this.toldOf = [];
        return { about: "", sent: command };
      }
      const open = this.vault.openNow();
      const shared = open && this.shares(open) ? await this.wordsOf(open) : null;
      const added = new Map<string, { words: string; about: string }>();
      // The open note goes along as it is.
      for (const place of placesIn(asked, this.known))
        if (!shared || open?.kind === "collection" || open?.path !== place.path)
          added.set(place.path, await this.wordsOfPlace(place));
      await this.lookForDecided();
      // Nothing of it was told when it was left while the notes were read.
      return isOn() ? { sent: this.sentWith(asked, shared, added), about: aboutAll(shared, added) } : null;
    });
  }

  private async wordsOf(open: OpenNow): Promise<{ words: string; about: string }> {
    try {
      return await this.vault.inWords(open);
    } catch {
      throw new CantAsk("What is open could not be read. Try again.");
    }
  }

  private async wordsOfPlace(place: Place): Promise<{ words: string; about: string }> {
    try {
      return await this.vault.placeInWords(place);
    } catch {
      // Or it could not be found again under its name, where it is now.
      this.picked.delete(place.name);
      throw new CantAsk(
        `“${place.name}” could not be read. It may have been moved or deleted. Add it again with @, or ask again without it.`,
      );
    }
  }

  /** The question with all that the assistant doesn't know yet. */
  private sentWith(
    asked: string,
    shared: { words: string } | null,
    added: ReadonlyMap<string, { words: string }>,
  ): string {
    this.forget();
    const today = `<today>${new Date().toLocaleDateString("sv")}</today>`;
    const open = shared?.words ?? NOTHING_OPEN;
    const { told } = this;
    const sent = [
      ...(today === told.today ? [] : [today]),
      ...(open === told.open ? [] : [open]),
      ...(this.decisions.length > 0 ? [`<decided>${this.decisions.join("; ")}</decided>`] : []),
      ...[...added].flatMap(([path, { words }]) => (told.added.get(path) === words ? [] : [words])),
      asked,
    ].join("\n\n");
    const words = [...added].map(([path, one]) => [path, one.words] as const);
    this.told = { today, open, added: new Map([...told.added, ...words]) };
    this.toldOf = this.decisions;
    this.decisions = [];
    return sent;
  }

  /** What the assistant no longer knows, or never got to read, is told again. */
  private forget(): void {
    const { isFresh, isSummedUp, isDropped } = this.chat;
    if (isFresh || isSummedUp || isDropped) this.told = NOTHING;
    if (isFresh) this.decisions = [];
    else if (isDropped) this.decisions.unshift(...this.toldOf);
  }

  /** The last question, when it failed. */
  async askAgain(): Promise<void> {
    const asked = this.chat.takeBack();
    if (asked !== null) await this.ask(asked);
  }

  /** The person can also decide in the Inbox or on the note's own page. */
  private async lookForDecided(): Promise<void> {
    for (const part of this.chat.undecided)
      if (!(await this.vault.waits(part.file))) this.decided(part, "elsewhere");
  }

  decided({ file, note, deletes }: Pick<Suggested, "file" | "note" | "deletes">, how: Decided): void {
    const what = `${deletes ? "deleting" : "the change to"} ${note.replace(/[<>\n]/g, " ")}`;
    this.decisions.push(
      how === "elsewhere"
        ? `approved or rejected ${what}, not known which: read the note if it matters`
        : `${how} ${what}`,
    );
    this.chat.decided(file, how);
  }

  /** What was shared or added by hand was for that chat, except what the box still names; what was left out stays out. */
  clear(words = ""): void {
    const named = placesIn(words, this.known);
    this.picked = new Map(named.map((place) => [place.name, place]));
    for (const [key, along] of this.chosen) if (along) this.chosen.delete(key);
    this.chat.clear();
  }
}
