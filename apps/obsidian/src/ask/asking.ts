// Kibako AI's chat and what goes along with each question. One for the whole plugin, so that closing the
// panel or moving it to another side does not end the chat.
import { CantAsk, Chat, type Decided, questionsIn, type Suggested, type Turn } from "./chat.ts";
import { type Connection, type Listener, type Model, USUAL_MODEL, USUAL_MODELS } from "./claude.ts";
import { commandIn } from "./commands.ts";
import { AGAIN, keptInWords, NOTHING_OPEN, type OpenNow } from "./open-now.ts";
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

interface Words {
  words: string;
  about: string;
}
/** What goes along with a question, as it was when the person sent it: they may look at something else since. */
interface Along {
  open: OpenNow | null;
  /** Of a collection, which is known as the person sees it only while they do. A note is read when its turn comes. */
  seen?: Promise<Words>;
  places: Place[];
}
/** Asked while another was being answered. */
export interface Queued extends Along {
  id: number;
  asked: string;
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

  /** Asked in this order, one after the other. The same array until it changes. */
  queue: readonly Queued[] = [];
  private nextId = 0;
  /** Which answer is shown of a question that was asked again, by its first turn; the newest when not said. */
  private kept: ReadonlyMap<number, number> = new Map();
  /** What went along with the last question. */
  private last: Along | null = null;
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
      // One that failed would most likely be followed by others that do.
      ended: (state) => {
        if (typeof state === "string") this.next();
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
      const stop = this.onChange(() => {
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
  onChange = (listener: () => void): (() => void) => {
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

  private alongWith(asked: string): Along {
    const now = this.vault.openNow();
    const open = now && this.shares(now) ? now : null;
    const places = commandIn(asked) ? [] : placesIn(asked, this.known);
    if (open?.kind !== "collection" || commandIn(asked)) return { open, places };
    const seen = this.vault.inWords(open);
    // Said when its turn comes.
    seen.catch(() => {});
    return { open, seen, places };
  }

  /** At once, or after the answer that is being written and what was asked before this. */
  async say(asked: string): Promise<void> {
    if (!this.chat.answering && this.queue.length === 0) return this.ask(asked);
    this.queue = [...this.queue, { id: this.nextId++, asked, ...this.alongWith(asked) }];
    this.tell();
    if (!this.chat.answering) this.next();
  }
  private next(): void {
    const [first, ...rest] = this.queue;
    if (!first) return;
    this.queue = rest;
    this.tell();
    void this.ask(first.asked, false, first);
  }
  /** Before the others, and without waiting for the answer that is being written. */
  sayNow(id: number): void {
    const first = this.queue.find((one) => one.id === id);
    if (!first) return;
    this.queue = [first, ...this.queue.filter((one) => one !== first)];
    this.tell();
    if (this.chat.answering) this.chat.stop();
    else this.next();
  }
  unsay(id: number): void {
    this.queue = this.queue.filter((one) => one.id !== id);
    this.tell();
  }

  async ask(asked: string, again = false, along = this.alongWith(asked)): Promise<void> {
    const prepare = async (isOn: () => boolean) => {
      const command = commandIn(asked);
      if (command) {
        this.forget();
        // What went with the question before it has been heard.
        this.toldOf = [];
        return { about: "", sent: command };
      }
      const { open, places } = along;
      this.last = along;
      const shared = open && (await this.wordsOf(open, along.seen));
      const added = new Map<string, { words: string; about: string }>();
      // The open note goes along as it is.
      for (const place of places)
        if (open?.kind === "collection" || open?.path !== place.path)
          added.set(place.path, await this.wordsOfPlace(place, along));
      await this.lookForDecided();
      // Nothing of it was told when it was left while the notes were read.
      // One that was started anew knows of no answer before.
      const words = again && !this.chat.isFresh ? `${AGAIN}\n\n${asked}` : asked;
      return isOn() ? { sent: this.sentWith(words, shared, added), about: aboutAll(shared, added) } : null;
    };
    await this.chat.ask(asked, prepare, again);
  }

  private async wordsOf(open: OpenNow, seen?: Promise<Words>): Promise<Words> {
    try {
      return await (seen ?? this.vault.inWords(open));
    } catch {
      throw new CantAsk(`“${open.title}” could not be read. It may have been deleted. Try again.`);
    }
  }

  private async wordsOfPlace(place: Place, along: Along): Promise<Words> {
    try {
      return await this.vault.placeInWords(place);
    } catch {
      // Or it could not be found again under its name, where it is now.
      this.picked.delete(place.name);
      if (this.last === along) this.last = { ...along, places: along.places.filter((one) => one !== place) };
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
      ...this.keptBefore(),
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

  /** The answer to show of these to one question. */
  shownOf(answers: readonly [Turn, ...Turn[]]): Turn {
    const kept = this.kept.get(answers[0].id);
    return answers.find(({ id }) => id === kept) ?? answers.at(-1) ?? answers[0];
  }
  keep(answers: readonly [Turn, ...Turn[]], { id }: Turn): void {
    this.kept = new Map(this.kept).set(answers[0].id, id);
    this.tell();
  }
  /** Changes whenever another answer is shown. */
  get showing(): unknown {
    return this.kept;
  }
  /** Said when the person goes on with an answer that is not the newest. */
  private keptBefore(): string[] {
    // The last one is the question that is being asked.
    const before = questionsIn(this.chat.shown().slice(0, -1)).at(-1);
    if (!before || this.chat.isFresh || this.chat.shown().at(-1)?.again) return [];
    const shown = this.shownOf(before);
    const said = shown.parts.flatMap((part) => (part.kind === "said" ? [part.text] : [])).join(" ");
    return shown === before.at(-1) || said.trim() === "" ? [] : [keptInWords(said)];
  }

  /** The last question once more, about the same: for another answer in the place of the one before. */
  async askAgain(): Promise<void> {
    const last = this.chat.shown().at(-1);
    if (!last || last.state === "answering" || last.wrote) return;
    const first = questionsIn(this.chat.shown()).at(-1)?.[0].id;
    this.kept = new Map([...this.kept].filter(([question]) => question !== first));
    const again = !this.chat.takeBack() || last.again;
    await this.ask(last.asked, again, this.last ?? undefined);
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
    this.queue = [];
    this.kept = new Map();
    this.tell();
    this.chat.clear();
  }
}
