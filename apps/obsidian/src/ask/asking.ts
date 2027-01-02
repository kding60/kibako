// One chat of Kibako AI and what goes along with each question. Not a part of the panel, so that closing that or
// moving it to another side does not end the chat.
import { Addresses } from "./addresses.ts";
import { CantAsk, Chat, type Decided, type Part, questionsIn, type Suggested, type Turn } from "./chat.ts";
import {
  type Connection,
  type Listener,
  type Model,
  type Powers,
  USUAL_MODEL,
  USUAL_MODELS,
} from "./claude.ts";
import { commandIn } from "./commands.ts";
import {
  type Attached,
  attachedFrom,
  CantAttach,
  checkRoom,
  contentOf,
  type FileBlock,
  nameFor,
  namesOf,
  thatFit,
} from "./files.ts";
import { type About, aboutMoved, asLeft, isWorthKeeping, type Kept, pageOf, placesMoved } from "./history.ts";
import {
  AGAIN,
  attachedInWords,
  earlierInWords,
  keptInWords,
  leftOutInWords,
  NOTHING_OPEN,
  type OpenNow,
  titleAt,
} from "./open-now.ts";
import { type Place, placesIn } from "./places.ts";
import { type Keeper, keysMoved, type Shelf } from "./shelf.ts";

/** What the plugin knows about the vault. */
export interface Vault extends Keeper {
  openNow: () => OpenNow | null;
  /** Whether the person lets it have this note without a type, like those with one. */
  mayHave: (path: string) => boolean;
  /** What is open in words for the assistant, and how much of it that is, for the person. */
  inWords: (open: OpenNow) => Promise<{ words: string; about: string }>;
  /** The notes and folders that can be added with an @. */
  places: () => Place[];
  /** The same as `inWords`, of one of those. */
  placeInWords: (place: Place) => Promise<{ words: string; about: string }>;
  /** Whether a suggestion is still there to be decided. */
  waits: (file: string) => Promise<boolean>;
  /** The same as `openNow`, of what was open once; null when it is gone. */
  openAt: (path: string) => OpenNow | null;
  /** With the name of Claude Code's own record of the chat, which it goes on with when there is one; null for none. */
  connect: (
    to: Listener,
    session: string | null,
    powers: Powers,
    addresses: Addresses,
  ) => Promise<Connection>;
  /** Whether Claude Code has that record. */
  recalls: (session: string) => boolean;
  /** Kept for the next chats too. */
  model: () => string;
  keepModel: (id: string) => void;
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
  files: readonly Attached[];
}
/** What goes of an attached file: words for all of them, and the file itself when it is no text. */
interface Contents {
  id: string;
  words: string;
  block: FileBlock | null;
  isLeftOut?: boolean;
}
const leftOut = ({ id, name, kind }: Attached): Contents => ({
  id,
  words: leftOutInWords(name, kind),
  block: null,
  isLeftOut: true,
});
/** Asked while another was being answered. */
export interface Queued extends Along {
  id: number;
  asked: string;
}

const NOTHING = { today: "", open: "", added: new Map<string, string>(), files: new Set<string>() };
const aboutAll = (shared: { about: string } | null, added: ReadonlyMap<string, { about: string }>) =>
  [...(shared ? [shared] : []), ...added.values()].map(({ about }) => about).join(", ");

const aboutOf = ({ open, places }: Along): About => ({ open: open?.path ?? null, places });
const newId = (): string => crypto.randomUUID();
/** While an answer is being written. */
const KEEP_EVERY = 2000;

const BECAME = {
  approved: "approved",
  rejected: "rejected",
  elsewhere: "approved or rejected, not known which",
  waits: "still waits",
};
/** An answer in words for the assistant, with what it did. */
const saidIn = (parts: readonly Part[]): string =>
  parts
    .flatMap((part) =>
      part.kind === "said"
        ? [part.text.trim()]
        : part.kind === "saved"
          ? [`[you ${part.changed ? "changed" : "saved"} ${part.note}]`]
          : part.kind === "suggested"
            ? [
                `[you suggested ${part.deletes ? "deleting" : "a change to"} ${part.note}: ${BECAME[part.decided ?? "waits"]}]`,
              ]
            : [],
    )
    .filter((text) => text !== "")
    .join("\n");

/** What is in the box and has not been sent. It goes along to another chat that takes the place of this one. */
interface Draft {
  words: string;
  /** From outside the vault. The same array until it changes. */
  files: readonly Attached[];
  /** Those that are being read to be added. The same array until it changes. */
  reading: readonly File[];
  /** The places the person has chosen after an @, by the name they have there. */
  picked: Map<string, Place>;
  /** Sent while a file is still being read: itself, or the words of a button. About what was open then. */
  due: ({ say: string | null } & Pick<Along, "open" | "seen">) | null;
  /** The chat that it is in now. */
  owner: Asking;
}
const isNothing = ({ words, files, reading }: Draft) =>
  words.trim() === "" && files.length === 0 && reading.length === 0;

const keyOf = (open: OpenNow) => `${open.kind}:${open.path}`;

export class Asking {
  readonly chat: Chat;
  /** What goes along here because the person pressed its name in the box. */
  private shared = new Set<string>();
  /** What the assistant was told last, so that it is not told again with every question. */
  private told = NOTHING;
  private draft: Draft = this.newDraft();
  private decisions: string[] = [];
  /** Those that went with the last question. */
  private toldOf: string[] = [];
  /** The last question had with it what was said before. */
  private toldEarlier = false;
  readonly id: string;
  /** It was deleted. */
  isGone = false;
  private session: string | null = null;
  private isWhole = false;
  /** The program that runs now has answered, so there was nothing wrong with the record it goes on with. */
  private isProven = false;
  /** Something was said in it while chats were not to be kept: from there on it isn't. */
  private isPrivate = false;
  /** How many of the decisions go with the question that is being sent, and whether what was said before does. */
  private going = { decisions: 0, earlier: false };
  private changed = 0;
  /** What went along with the last question of a chat that was opened again. */
  private about: About | null = null;
  /** What was kept of this one last. */
  private written: unknown = null;
  private keeping: ReturnType<typeof setTimeout> | null = null;

  /** What it can do in this chat. The same object until it changes. */
  powers: Powers;
  /** What of that the person chose here, whatever the settings say. */
  private chosen: Partial<Powers> = {};
  /** The program that answers now was started with others. */
  private isOutdated = false;
  /** The pages that may be opened in this chat, and the files in which their addresses were looked for. */
  private addresses = new Addresses();
  private readFiles = new Set<string>();
  /** Those it was started with. */
  private running: Powers;
  /** And the model that answers there. */
  private answersWith: string;

  /** Asked in this order, one after the other. The same array until it changes. */
  queue: readonly Queued[] = [];
  private nextId = 0;
  /** Which answer is shown of a question that was asked again, by its first turn; the newest when not said. */
  private kept: ReadonlyMap<number, number> = new Map();
  /** What went along with the last question. */
  private last: Along | null = null;
  private wasAnswering = false;
  private choosing = new Set<() => void>();
  /** The one that answers for certain, while another is asked for. */
  private accepted: string;

  constructor(
    private vault: Vault,
    private shelf: Shelf,
    /** What it is about, by its path: a note or a collection. Null for a chat that was begun with none open. */
    public page: string | null,
    /** An answer has ended, and no other is begun. */
    private rested: () => void,
    kept?: Kept,
  ) {
    this.accepted = vault.model();
    this.answersWith = this.accepted;
    this.powers = shelf.powers;
    this.running = this.powers;
    this.id = kept?.id ?? newId();
    const connect = (to: Listener) => vault.connect(to, this.recorded(), this.powers, this.addresses);
    this.chat = new Chat(connect, {
      changed: (model, isDone) => {
        if (isDone) this.accepted = model;
        else {
          this.answersWith = this.accepted;
          // Another may have been chosen since.
          if (this.model === model) this.choose(this.accepted);
          vault.refused(this.nameOf(model));
        }
      },
      // One that failed would most likely be followed by others that do.
      ended: (state) => {
        if (state === "done") {
          this.isProven = true;
          // Heard for certain.
          this.toldOf = [];
        }
        if (this.isOutdated) this.startAgain();
        if (typeof state === "string") this.next();
        if (!this.chat.answering) this.rested();
      },
      sent: () => {
        const { decisions, earlier } = this.going;
        this.toldOf = this.decisions.slice(0, decisions);
        this.decisions = this.decisions.slice(decisions);
        this.toldEarlier = earlier;
        this.isWhole = true;
      },
      // When it could not go on with its record, the next one is told what was said instead.
      gone: () => {
        if (!this.isProven) this.session = null;
      },
      can: ({ models, commands }) => {
        shelf.can(models, commands);
        // One that is gone from the list since it was chosen.
        if (models && !models.some(({ id }) => id === this.model))
          this.use((models.find(({ id }) => id === USUAL_MODEL) ?? models[0] ?? { id: USUAL_MODEL }).id);
      },
    });
    if (kept) this.goOnWith(kept);
    this.chat.subscribe(() => {
      // The list of chats says so, also of one that is not kept.
      if (this.wasAnswering !== this.chat.answering) {
        this.wasAnswering = this.chat.answering;
        shelf.tell();
      }
      const turns = this.chat.shown();
      if (turns === this.written) return;
      if (!this.chat.answering || turns.length !== shelf.find(this.id)?.turns.length) this.keepNow();
      else this.keeping ??= setTimeout(() => this.keepNow(), KEEP_EVERY);
    });
  }

  private get isKept(): boolean {
    return this.vault.keeps() && !this.isPrivate;
  }
  /** Claude Code has a record of this chat to go on with. */
  private get isRecorded(): boolean {
    return this.isKept && this.session !== null && this.vault.recalls(this.session);
  }
  /** For a program that starts now. */
  private recorded(): string | null {
    this.isProven = false;
    this.isOutdated = false;
    this.running = this.powers;
    this.answersWith = this.model;
    this.accepted = this.model;
    // A record that is begun now has nothing of what was said before.
    if (!this.isRecorded) this.isWhole = false;
    if (!this.isKept) return null;
    this.session ??= newId();
    return this.session;
  }

  // ---- The chats that are kept ----

  private keepNow(isKept = this.isKept): void {
    if (this.keeping) clearTimeout(this.keeping);
    this.keeping = null;
    const { id, session, isWhole, changed, last } = this;
    const turns = this.chat.shown();
    if (this.isGone || !isKept || !isWorthKeeping(turns)) return;
    this.written = turns;
    this.shelf.put({
      id,
      page: this.page,
      session,
      isWhole,
      changed,
      turns,
      shown: [...this.kept],
      decisions: [...this.decisions],
      about: last ? aboutOf(last) : this.about,
      queue: this.queue.map((one) => ({ asked: one.asked, about: aboutOf(one), files: one.files })),
      chosen: this.chosen,
      addresses: this.addresses.all(),
    });
  }

  private goOnWith(chat: Kept): void {
    this.page = pageOf(chat);
    this.session = chat.session;
    this.isWhole = chat.isWhole;
    this.changed = chat.changed;
    this.kept = new Map(chat.shown);
    this.decisions = [...chat.decisions];
    this.about = chat.about;
    this.choosePowers(chat.chosen ?? {});
    this.addresses = Addresses.from(chat.addresses ?? []);
    this.queue = chat.queue.map(({ asked, about, files }) => ({
      id: this.nextId++,
      asked,
      ...this.alongAgain(about, files),
    }));
    const turns = asLeft(chat.turns);
    this.written = turns;
    this.chat.load(turns);
    // Its suggestions may have been decided since.
    void this.lookForDecided();
  }

  /** The person wants chats kept from now on, or no longer. What is kept already stays. */
  keepsChanged(): void {
    if (this.vault.keeps()) {
      // One that was started meanwhile writes no record of what is said next.
      if (!this.isPrivate) this.chat.close();
      this.keepNow();
      return;
    }
    const wasKept = !this.isPrivate;
    // The program is writing a record.
    this.chat.close();
    // As far as it got until now.
    this.keepNow(wasKept);
    this.tell();
  }

  /** The person lets it have other notes than before, or do other things to them: the program that runs was started without. */
  reachChanged(): void {
    this.chat.close();
    this.tell();
  }

  /** With the next question, by a program that is told what this one may not have read. */
  private startAgain(): void {
    this.forget();
    this.chat.close();
  }
  /** What the settings say it can do in every chat. */
  get usual(): Powers {
    return this.shelf.powers;
  }
  private choosePowers(chosen: Partial<Powers>): void {
    this.chosen = chosen;
    this.powers = { ...this.usual, ...chosen };
  }
  /** The settings say something else now. */
  usualChanged(): void {
    const { web, subagents } = this.powers;
    this.choosePowers(this.chosen);
    if (web !== this.powers.web || subagents !== this.powers.subagents) this.restartWith();
    else this.tell();
  }
  private restartWith(): void {
    if (this.chat.answering) this.isOutdated = true;
    else this.startAgain();
    this.keepNow();
    this.tell();
  }
  /** What the person turned on or off doesn't count for the answer that is being written. */
  get isLater(): boolean {
    const { web, subagents } = this.running;
    return this.chat.answering && (web !== this.powers.web || subagents !== this.powers.subagents);
  }
  /** In this chat, from the next question on: what is being answered is finished as it was begun. */
  allow(power: keyof Powers, isOn: boolean): void {
    if (this.powers[power] === isOn) return;
    const { [power]: _, ...others } = this.chosen;
    // Turned back to what is usual, it follows the settings again.
    this.choosePowers(this.usual[power] === isOn ? others : { ...others, [power]: isOn });
    this.restartWith();
  }

  get models(): readonly Model[] {
    return this.shelf.models;
  }
  get commands(): readonly string[] | null {
    return this.shelf.commands;
  }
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
    const stop = this.shelf.onChange(listener);
    return () => {
      stop();
      this.choosing.delete(listener);
    };
  };
  /** Also in the middle of a chat, which goes on with what was said. */
  use(model: string): void {
    if (model === this.model) return;
    if (!this.chat.isStarted) this.accepted = model;
    this.choose(model);
    this.answerWith(model);
  }
  private answerWith(model: string): void {
    this.answersWith = model;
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

  // ---- What is in the box ----

  private newDraft(): Draft {
    return { words: "", files: [], reading: [], picked: new Map(), due: null, owner: this };
  }
  /** From the chat that this one takes the place of, unless something is in the box here already. */
  takeDraft(from: Asking): void {
    if (!isNothing(this.draft) || isNothing(from.draft)) return;
    const { draft } = from;
    from.draft = from.newDraft();
    // It was to be sent in that one.
    draft.due = null;
    draft.owner = this;
    const named = placesIn(draft.words, [...draft.picked.values()]);
    draft.picked = new Map(named.map((place) => [place.name, place]));
    this.draft = draft;
  }
  get words(): string {
    return this.draft.words;
  }
  write(words: string): void {
    this.draft.words = words;
    // Not half of what is still being written.
    if (this.draft.due?.say === null) this.draft.due = null;
    this.tell();
  }
  /** For the next question. */
  get files(): readonly Attached[] {
    return this.draft.files;
  }
  get reading(): readonly File[] {
    return this.draft.reading;
  }

  pick(place: Place): void {
    this.draft.picked.set(place.name, place);
  }
  /** Only what was chosen: a name that somebody just writes adds nothing. */
  get known(): Place[] {
    return [...this.draft.picked.values()];
  }

  /** For the next question. `cannot` hears why one could not be, in words for the person. */
  async attach(files: readonly File[], cannot: (why: string) => void): Promise<void> {
    // It can be in the box of another chat by the time they are read.
    const { draft } = this;
    draft.reading = [...draft.reading, ...files];
    draft.owner.tell();
    for (const file of files) {
      try {
        const one = await attachedFrom(file, nameFor(file, draft.files));
        checkRoom(draft.files, one);
        draft.files = [...draft.files, one];
      } catch (error) {
        // It was to go with this one.
        draft.due = null;
        cannot(error instanceof CantAttach ? error.message : `“${file.name}” could not be read.`);
      }
      draft.reading = draft.reading.filter((one) => one !== file);
      draft.owner.tell();
    }
    if (draft.reading.length === 0) await draft.owner.sayDue();
  }
  private async sayDue(): Promise<void> {
    const { draft } = this;
    const { due } = draft;
    draft.due = null;
    if (!due || this.isGone) return;
    const asked = (due.say ?? draft.words).trim();
    if (asked === "" && draft.files.length === 0) return;
    const sent = this.say(asked, due);
    if (due.say === null) this.write("");
    await sent;
  }
  /**
   * Sent while a file is still being read, which goes along: what is in the box, or the words of a button. About
   * what is open now, also when the person looks at something else by then.
   */
  sayWhenRead(say: string | null): void {
    this.draft.due = { say, ...this.openWith() };
  }
  detach(id: string): void {
    this.draft.files = this.files.filter((file) => file.id !== id);
    this.tell();
  }
  /** What was attached goes with one question, and stays for the next one when this is a command. */
  private takeFiles(asked: string): readonly Attached[] {
    const files = commandIn(asked) ? [] : this.files;
    if (files.length > 0) {
      this.draft.files = [];
      this.tell();
    }
    return files;
  }

  /** Whether this goes along. An ordinary note that it may not have by itself, only when the person says so. */
  shares(open: OpenNow): boolean {
    if (this.shared.has(keyOf(open))) return true;
    if (this.shelf.leftOut.has(keyOf(open))) return false;
    return open.kind !== "ordinary" || this.vault.mayHave(open.path);
  }

  share(open: OpenNow, along: boolean): void {
    const [to, from] = along ? [this.shared, this.shelf.leftOut] : [this.shelf.leftOut, this.shared];
    to.add(keyOf(open));
    from.delete(keyOf(open));
  }

  private openWith(): Pick<Along, "open" | "seen"> {
    const now = this.vault.openNow();
    const open = now && this.shares(now) ? now : null;
    if (open?.kind !== "collection") return { open };
    const seen = this.vault.inWords(open);
    // Said when its turn comes.
    seen.catch(() => {});
    return { open, seen };
  }
  private alongWith(asked: string, files = this.takeFiles(asked), now?: Pick<Along, "open" | "seen">): Along {
    if (commandIn(asked)) return { open: null, places: [], files: [] };
    const { open, seen } = now ?? this.openWith();
    return { open, ...(seen && { seen }), places: placesIn(asked, this.known), files };
  }

  /** At once, or after the answer that is being written and what was asked before this. */
  async say(asked: string, now?: Pick<Along, "open" | "seen">): Promise<void> {
    const along = this.alongWith(asked, undefined, now);
    if (!this.chat.answering && this.queue.length === 0) return this.ask(asked, false, along);
    this.queue = [...this.queue, { id: this.nextId++, asked, ...along }];
    this.keepNow();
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
  unsay(id: number): Queued | null {
    const gone = this.queue.find((one) => one.id === id) ?? null;
    this.queue = this.queue.filter((one) => one.id !== id);
    this.keepNow();
    this.tell();
    return gone;
  }
  /** Back into the box, to be changed: its words, and what was attached to it. */
  takeBack(id: number): string {
    const gone = this.unsay(id);
    if (!gone) return "";
    this.draft.files = [...gone.files, ...this.files];
    this.tell();
    return gone.asked;
  }

  async ask(asked: string, again = false, about?: Along): Promise<void> {
    if (this.chat.answering) return;
    const along = about ?? this.alongWith(asked);
    // Another was chosen in another chat since.
    if (this.chat.isStarted && this.answersWith !== this.model) this.answerWith(this.model);
    this.changed = Date.now();
    if (!this.vault.keeps()) this.isPrivate = true;
    // Kept from the start, in case there is never an answer.
    if (!commandIn(asked)) this.last = along;
    const prepare = async (isOn: () => boolean) => {
      const command = commandIn(asked);
      if (command) {
        this.forget();
        // What went with the question before it has been heard.
        this.toldOf = [];
        return { about: "", sent: command };
      }
      const { open, places } = along;
      const shared = open && (await this.wordsOf(open, along.seen));
      const added = new Map<string, { words: string; about: string }>();
      // The open note goes along as it is.
      for (const place of places)
        if (open?.kind === "collection" || open?.path !== place.path)
          added.set(place.path, await this.wordsOfPlace(place, along));
      this.forget();
      const own = this.notTold(along.files);
      const missed = this.notTold(this.unheard()).filter(({ id }) => !own.some((one) => one.id === id));
      const fitting = thatFit(missed, own);
      const files = [
        ...missed.filter((one) => !fitting.includes(one)).map(leftOut),
        ...(await this.contentsOf([...fitting, ...own])),
      ];
      await this.lookForDecided();
      if (this.powers.web) await this.findAddresses();
      const words = again ? `${AGAIN}\n\n${asked}`.trimEnd() : asked;
      // Nothing of it was told when it was left while the notes were read.
      return isOn()
        ? { ...this.sentWith(words, shared, added, files), about: aboutAll(shared, added) }
        : null;
    };
    await this.chat.ask(asked, prepare, again, along.files);
  }

  /** In all that the person wrote and attached in this chat: also before the web was turned on. */
  private async findAddresses(): Promise<void> {
    const { addresses, readFiles } = this;
    for (const { asked, files = [] } of this.chat.shown()) {
      addresses.addFrom(asked);
      for (const { id, kind, file } of files) {
        if (kind !== "text" || !file || readFiles.has(id)) continue;
        readFiles.add(id);
        addresses.addFrom(await file.text().catch(() => ""));
      }
    }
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
      this.draft.picked.delete(place.name);
      if (this.last === along) this.last = { ...along, places: along.places.filter((one) => one !== place) };
      throw new CantAsk(
        `“${place.name}” could not be read. It may have been moved or deleted. Add it again with @, or ask again without it.`,
      );
    }
  }

  private notTold(files: readonly Attached[]): Attached[] {
    return [...new Map(files.map((file) => [file.id, file])).values()].filter(
      ({ id }) => !this.told.files.has(id),
    );
  }
  /**
   * What was attached to the questions just before this one that were never answered: the assistant may not have
   * got it, and the person sees it in the chat.
   */
  private unheard(): Attached[] {
    const before = this.chat.shown().slice(0, -1);
    // A command takes no files along.
    const answered = before.findLastIndex(({ state, asked }) => state === "done" && !commandIn(asked));
    return before.slice(answered + 1).flatMap(({ files = [] }) => files.filter(({ file }) => file !== null));
  }
  private async contentsOf(files: readonly Attached[]): Promise<Contents[]> {
    const contents: Contents[] = [];
    for (const file of files)
      try {
        const content = await contentOf(file);
        const text = "text" in content ? content.text : null;
        const words = attachedInWords(file.name, file.kind, text);
        contents.push({ id: file.id, words, block: "block" in content ? content.block : null });
      } catch {
        throw new CantAsk(`“${file.name}” is not there any more. Add it again and ask once more.`);
      }
    return contents;
  }

  /** The question with all that the assistant doesn't know yet. */
  private sentWith(
    asked: string,
    shared: { words: string } | null,
    added: ReadonlyMap<string, { words: string }>,
    files: readonly Contents[],
  ): { sent: string; files: FileBlock[] } {
    this.forget();
    const today = `<today>${new Date().toLocaleDateString("sv")}</today>`;
    const open = shared?.words ?? NOTHING_OPEN;
    const { told } = this;
    const earlier = this.earlier(new Set(files.map(({ id }) => id)));
    const sent = [
      ...(today === told.today ? [] : [today]),
      ...(earlier === "" ? [] : [earlier]),
      ...(open === told.open ? [] : [open]),
      // Only the answers that are shown are in what was said earlier.
      ...(earlier === "" ? this.keptBefore() : []),
      ...(this.decisions.length > 0 ? [`<decided>${this.decisions.join("; ")}</decided>`] : []),
      ...[...added].flatMap(([path, { words }]) => (told.added.get(path) === words ? [] : [words])),
      ...files.map(({ words }) => words),
      ...(asked === "" ? [] : [asked]),
    ].join("\n\n");
    const words = [...added].map(([path, one]) => [path, one.words] as const);
    this.told = {
      today,
      open,
      added: new Map([...told.added, ...words]),
      files: new Set([...told.files, ...files.flatMap(({ id, isLeftOut }) => (isLeftOut ? [] : [id]))]),
    };
    this.going = { decisions: this.decisions.length, earlier: earlier !== "" };
    // A picture alone that is asked about again, and is known.
    return { sent: sent === "" ? AGAIN : sent, files: files.flatMap(({ block }) => (block ? [block] : [])) };
  }

  /** What the assistant no longer knows, or never got to read, is told again. */
  private forget(): void {
    const { isFresh, isSummedUp, isDropped } = this.chat;
    if (isFresh || isSummedUp || isDropped)
      this.told = { ...NOTHING, files: new Set(isFresh ? this.recordedFiles() : []) };
    if (isFresh || isDropped) this.decisions.unshift(...this.toldOf.splice(0));
    if (isDropped && this.toldEarlier) this.isWhole = false;
  }

  /** Those that Claude Code has itself when it goes on with its record. A summary has none of them. */
  private recordedFiles(): string[] {
    if (!this.isWhole || !this.isRecorded) return [];
    const turns = this.chat.shown();
    const summed = turns.findLastIndex(({ parts }) => parts.some(({ kind }) => kind === "summed"));
    return turns
      .slice(summed + 1)
      .flatMap(({ state, files = [] }) => (state === "done" ? files.map(({ id }) => id) : []));
  }

  /** What was said before the last question, when the program that is asked now doesn't know it. */
  private earlier(going: ReadonlySet<string>): string {
    const before = this.chat.shown().slice(0, -1);
    if (before.length === 0 || (this.isWhole && (!this.chat.isFresh || this.isRecorded))) return "";
    return earlierInWords(
      questionsIn(before).flatMap((answers) => {
        const { asked, about, files = [], parts } = this.shownOf(answers);
        return commandIn(asked)
          ? []
          : [
              {
                asked,
                about,
                files: namesOf(files.filter(({ id }) => !going.has(id))),
                answer: saidIn(parts),
              },
            ];
      }),
    );
  }

  /** The answer to show of these to one question. */
  shownOf(answers: readonly [Turn, ...Turn[]]): Turn {
    const kept = this.kept.get(answers[0].id);
    return answers.find(({ id }) => id === kept) ?? answers.at(-1) ?? answers[0];
  }
  keep(answers: readonly [Turn, ...Turn[]], { id }: Turn): void {
    this.kept = new Map(this.kept).set(answers[0].id, id);
    this.keepNow();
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
    if (!before || this.chat.shown().at(-1)?.again) return [];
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
    const about = this.last ?? (this.about ? this.alongAgain(this.about) : this.alongWith(last.asked, []));
    const along = { ...about, files: last.files ?? [] };
    await this.ask(last.asked, again, along);
  }
  private alongAgain({ open: path, places }: About, files: readonly Attached[] = []): Along {
    // One that is gone is known by its name still, and can't be read when its turn comes.
    const title = path === null ? "" : titleAt(path);
    const open =
      path === null ? null : (this.vault.openAt(path) ?? { kind: "ordinary" as const, path, title });
    return { open, places: [...places], files };
  }

  /** The person can also decide in the Inbox or on the note's own page. */
  private async lookForDecided(): Promise<void> {
    for (const part of this.chat.undecided)
      if (!(await this.vault.waits(part.file))) this.decided(part, "elsewhere");
  }

  decided({ file, note, deletes }: Pick<Suggested, "file" | "note" | "deletes">, how: Decided): void {
    // Found out meanwhile, when the files were looked at.
    if (!this.chat.undecided.some((one) => one.file === file)) return;
    const what = `${deletes ? "deleting" : "the change to"} ${note.replace(/[<>\n]/g, " ")}`;
    this.decisions.push(
      how === "elsewhere"
        ? `approved or rejected ${what}, not known which: read the note if it matters`
        : `${how} ${what}`,
    );
    this.chat.decided(file, how);
  }

  /** Nothing was said in it, and nothing is in its box. */
  get isBlank(): boolean {
    return this.chat.shown().length === 0 && isNothing(this.draft);
  }
  /** A note, a folder or a collection was renamed or moved. */
  moved(from: string, to: string): void {
    keysMoved(this.shared, from, to);
    if (this.page === from) this.page = to;
    if (this.about) this.about = aboutMoved(this.about, from, to);
    const openMoved = (open: OpenNow | null | undefined) => {
      // The plugin knows its file by this very object.
      if (open?.path === from)
        Object.assign(open, { path: to, ...(open.kind !== "collection" && { title: titleAt(to) }) });
    };
    openMoved(this.draft.due?.open);
    const along = <Of extends Along>(one: Of): Of => {
      openMoved(one.open);
      return { ...one, places: [...placesMoved(one.places, from, to)] };
    };
    if (this.last) this.last = along(this.last);
    this.queue = this.queue.map(along);
    for (const [name, place] of this.draft.picked)
      if (place.path === from) this.draft.picked.set(name, { ...place, path: to });
  }
  /** The person goes to another chat in its place: nothing more is saved by an answer that nobody reads. */
  leave(): void {
    this.draft.due = null;
    this.close();
  }
  /** An answer that is being written ends here, and is kept as far as it got. */
  close(): void {
    this.chat.close();
    // One with only commands in it isn't kept.
    if (this.session !== null && !this.shelf.find(this.id)) this.vault.forget(this.session);
  }
}
