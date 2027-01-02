// One chat in Kibako AI: what was asked, what came back so far, and the program that answers. Knows nothing
// of Obsidian or of how the program is started.
import {
  type Abilities,
  abilitiesOf,
  type Connection,
  isRefused,
  type Line,
  type Listener,
  OPENED_AS,
} from "./claude.ts";
import type { Attached, FileBlock } from "./files.ts";

/** What the assistant did. */
export type Did =
  | { kind: "searched"; words: string }
  | { kind: "read"; note: string }
  /** On the web. */
  | { kind: "online"; words: string }
  /** `failed`: it was asked for, and didn't come. */
  | { kind: "opened"; address: string; failed?: true }
  /** A subagent did. */
  | { kind: "helped"; task: string }
  /** `changed`: something that was there is different now, or gone. */
  | { kind: "saved"; note: string; isNew: boolean; changed?: true }
  /** Waits for the person in `file`. `decided` once it doesn't: "elsewhere" when that was not in this chat. */
  | { kind: "suggested"; note: string; file: string; deletes: boolean; decided?: Decided };
export type Decided = "approved" | "rejected" | "elsewhere";
export type Suggested = Extract<Did, { kind: "suggested" }>;

/** `summed`: what was said before is now a summary to the assistant. */
export type Part = { kind: "said"; text: string } | { kind: "summed" } | Did;

/** What it is busy with, while nothing of it can be shown yet. */
export type Doing =
  | { kind: "searched"; words: string }
  | { kind: "read"; note: string }
  | { kind: "online"; words: string }
  | { kind: "opened"; address: string }
  /** What each subagent that is at work looks into. */
  | { kind: "helping"; tasks: string[] }
  | { kind: "writing" }
  | { kind: "summing" };

export interface Turn {
  id: number;
  asked: string;
  /** The question before it once more, for another answer. */
  again: boolean;
  /** What went along with it, in a few words; "" for nothing. */
  about: string;
  /** What the person added to it from outside the vault. */
  files?: readonly Attached[];
  parts: Part[];
  /** Something was saved or suggested, or may have been: asked again, it would be there twice. */
  wrote: boolean;
  doing?: Doing;
  /** Asked to stop, and not confirmed yet. */
  stopping?: boolean;
  state: "answering" | "done" | "stopped" | { failed: string };
}

/** What goes to the assistant with a question. */
export interface Question {
  about: string;
  /** The words that are really sent, or the command of Claude Code that is run. */
  sent: string | { name: string; more: string };
  files?: readonly FileBlock[];
}

/** A question can't be sent, for a reason that is for the person as it is. */
export class CantAsk extends Error {}

/** What a chat tells its owner that is not part of an answer. */
export interface News {
  /** Whether a model that was asked for answers from now on. If not, the one before goes on. */
  changed?: (model: string, isDone: boolean) => void;
  can?: (abilities: Abilities) => void;
  /** There is room for the next question. Not when the chat itself was ended. */
  ended?: (state: Turn["state"]) => void;
  /** The question has gone to the program. */
  sent?: () => void;
  /** The program ended by itself, before what it was busy with is said to have ended. */
  gone?: () => void;
}

const isIn = (part: Part, file: string): part is Suggested =>
  part.kind === "suggested" && !part.decided && part.file === file;

/**
 * The turn that a suggestion waits in; undefined when it did not come from this chat. One made again while it
 * waits is the same file, and belongs to the last turn that made it.
 */
export const turnOf = (turns: readonly Turn[], file: string): Turn | undefined =>
  turns.findLast((turn) => turn.parts.some((part) => isIn(part, file)));

/** Each question with its answers: more than one when it was asked again. */
export function questionsIn(turns: readonly Turn[]): [Turn, ...Turn[]][] {
  const questions: [Turn, ...Turn[]][] = [];
  for (const turn of turns) {
    const last = questions.at(-1);
    if (last && turn.again) last.push(turn);
    else questions.push([turn]);
  }
  return questions;
}

/** Nothing answers it any more. */
export const turnIsOver = (turn: Turn): Turn => ({
  ...turn,
  state: turn.state === "answering" ? "stopped" : turn.state,
  doing: undefined,
  stopping: false,
});

type Block = { type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> } & {
  tool_use_id?: string;
  content?: unknown;
};

const WRITES = /^(?:create|change|delete)_note$/;
const TOOL = "mcp__kibako__";
/** Claude Code's own that it can have. The last was called Task before. */
const OTHER_TOOLS = /^(?:WebSearch|WebFetch|Agent|Task)$/;
const isSubagent = (tool: string) => tool === "Agent" || tool === "Task";
const wordsOf = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const textIn = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((c: Block) => c.text ?? "").join("\n")
      : "";

/** What a finished tool call comes to for the person; null for one that did nothing they would miss. */
function didOf(tool: string, input: Record<string, unknown>, result: string, failed: boolean): Did | null {
  // The web has heard of these, and a subagent was at work, whatever came of it.
  if (tool === "WebFetch" || isSubagent(tool)) {
    if (isRefused(result) || /^REDIRECT DETECTED/.test(result)) return null;
    if (isSubagent(tool))
      return { kind: "helped", task: wordsOf(input.description) || "a part of the question" };
    const address = wordsOf(input.url);
    if (!/^https?:\/\//i.test(address)) return null;
    const isGone = failed || /^The server returned HTTP [45]/.test(result);
    return { kind: "opened", address, ...(isGone && { failed: true as const }) };
  }
  if (failed) return null;
  const path = typeof input.path === "string" ? input.path : "";
  switch (tool) {
    case "read_note":
      return path === "" ? null : { kind: "read", note: path };
    case "search_notes":
      return typeof input.query === "string" && input.query.trim() !== ""
        ? { kind: "searched", words: input.query.trim() }
        : null;
    case "WebSearch": {
      const words = wordsOf(input.query);
      return words === "" ? null : { kind: "online", words };
    }
    case "create_note":
    case "change_note":
    case "delete_note": {
      const [, how, saved] = /^(Saved|Changed) (.+\.md)\.$/m.exec(result) ?? [];
      if (saved)
        return {
          kind: "saved",
          note: saved,
          isNew: tool === "create_note",
          ...(how === "Changed" && { changed: true as const }),
        };
      const file = /^Not changed yet: .* waits for the user in (.+?\.md)\. /m.exec(result)?.[1];
      return file ? { kind: "suggested", note: path, file, deletes: tool === "delete_note" } : null;
    }
    default:
      return null;
  }
}

function doingOf(tool: string, input: Record<string, unknown>): Doing | undefined {
  if (WRITES.test(tool)) return { kind: "writing" };
  const did = didOf(tool, input, "", false);
  return did?.kind === "read" || did?.kind === "searched" || did?.kind === "online" || did?.kind === "opened"
    ? did
    : undefined;
}

/** What went wrong, as the person can act on it. */
export function reasonFor(said: string): string {
  if (/\/login|not logged in|authentication|invalid api key|oauth/i.test(said))
    return "Claude Code isn’t signed in. Run `claude` in a terminal, sign in, then ask again.";
  if (/unknown option/i.test(said))
    return "This version of Claude Code is too old for Kibako AI. Run `claude update` in a terminal, then ask again.";
  return said.trim() || "Claude Code stopped without saying why. Ask again to start it anew.";
}

export class Chat {
  private turns: readonly Turn[] = [];
  private listeners = new Set<() => void>();
  private connection: Connection | null = null;
  private opening: Promise<Connection> | null = null;
  private fresh = true;
  private summedUp = false;
  private dropped = false;
  /** It could not be started, or ended by itself: not to be tried again with every key that is pressed. */
  private unwell = false;
  /** Asked for and not answered yet. */
  private changing: string[] = [];
  /** Lines that were read. Some come again after a chat was summed up. */
  private seen = new Set<unknown>();
  /** Whether the last turn was a question that was sent, and not a command. */
  private isSent = false;
  /** The last turn has not gone to the program yet. */
  private isWaiting = false;
  /** Of the connection that is wanted now: one that was closed has nothing more to say. */
  private run = 0;
  /** Tool calls that have not come back. */
  private calls = new Map<string, { tool: string; input: Record<string, unknown>; isSub: boolean }>();
  /** Text of this message came in pieces, so the whole of it that follows is known. */
  private inPieces = false;
  private stopping = false;
  private nextId = 0;
  private telling: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private open: (to: Listener) => Promise<Connection>,
    private news: News = {},
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** The same array until something changed. */
  shown = (): readonly Turn[] => this.turns;

  get answering(): boolean {
    return this.turns.at(-1)?.state === "answering";
  }

  /**
   * The program that knew what was said before is gone, or was never asked. The next one knows it only when it goes
   * on with a record of the chat.
   */
  get isFresh(): boolean {
    return this.fresh;
  }

  /** It knows only a summary of what it was told before, until the next question. */
  get isSummedUp(): boolean {
    return this.summedUp;
  }

  /**
   * It may never have read the last question, nor what went along with it: Claude Code drops one that is stopped
   * before the model has it, and doesn't say so.
   */
  get isDropped(): boolean {
    return this.dropped;
  }

  get isStarted(): boolean {
    return this.connection !== null;
  }

  /** Starts the program before there is a question. What goes wrong is said when there is one. */
  async warm(): Promise<void> {
    if (this.unwell) return;
    await this.connected().catch(() => {
      this.unwell = true;
    });
  }

  private connected(): Promise<Connection> {
    if (this.connection) return Promise.resolve(this.connection);
    if (this.opening) return this.opening;
    const run = this.run;
    const opening = this.open({
      line: (line) => {
        if (run === this.run) this.read(line);
      },
      gone: (why) => {
        if (run !== this.run) return;
        this.drop();
        this.news.gone?.();
        if (this.answering) this.finish(this.stopping ? "stopped" : { failed: reasonFor(why) });
        else this.unwell = true;
      },
    }).then(
      (opened) => {
        // Stopped or started over while it was being found.
        if (run !== this.run) opened.close();
        else {
          this.connection = opened;
          this.opening = null;
        }
        return opened;
      },
      (error) => {
        if (run === this.run) this.opening = null;
        throw error;
      },
    );
    this.opening = opening;
    return opening;
  }

  /** From here on, what the program that was wanted until now says is not heard. */
  private drop(): void {
    this.run += 1;
    this.connection = null;
    this.opening = null;
    this.fresh = true;
    this.summedUp = false;
    this.dropped = false;
    this.changing = [];
    this.seen.clear();
  }

  /**
   * `prepare` reads what goes along, and gives null when `isOn` says that the question was stopped or left while
   * it did.
   */
  async ask(
    asked: string,
    prepare: (isOn: () => boolean) => Promise<Question | null>,
    again = false,
    files: readonly Attached[] = [],
  ): Promise<void> {
    if (this.answering) return;
    const run = this.run;
    this.stopping = false;
    this.inPieces = false;
    this.calls.clear();
    this.unwell = false;
    this.isSent = false;
    this.isWaiting = true;
    const turn: Turn = {
      id: this.nextId++,
      asked,
      again,
      about: "",
      ...(files.length > 0 && { files }),
      parts: [],
      wrote: false,
      state: "answering",
    };
    const isOn = () => run === this.run && this.answering && this.turns.at(-1)?.id === turn.id;
    this.turns = [...this.turns, turn];
    this.tell();
    try {
      const question = await prepare(isOn);
      if (!question || !isOn()) return;
      const { about, sent, files = [] } = question;
      this.change((it) => ({ ...it, about }));
      this.tell();
      const connection = await this.connected();
      if (!isOn()) return;
      this.isWaiting = false;
      this.isSent = typeof sent === "string";
      if (typeof sent === "string") {
        this.fresh = false;
        this.summedUp = false;
        this.dropped = false;
        connection.send(sent, files);
        this.news.sent?.();
      } else connection.run(sent.name, sent.more);
    } catch (error) {
      if (!isOn()) return;
      const why = error instanceof Error ? error.message : String(error);
      this.finish({ failed: error instanceof CantAsk ? why : reasonFor(why) });
    }
  }

  /** Takes away the last question when no answer came of it, to ask it again. Whether it did. */
  takeBack(): boolean {
    const last = this.turns.at(-1);
    if (!last || last.wrote || last.parts.some((p) => p.kind === "said" && p.text.trim() !== ""))
      return false;
    this.turns = this.turns.slice(0, -1);
    return true;
  }

  stop(): void {
    if (!this.answering) return;
    this.stopping = true;
    if (this.connection) {
      if (this.isWaiting) this.finish("stopped");
      else {
        this.connection.stop();
        this.change((turn) => ({ ...turn, stopping: true }));
        this.tell();
      }
    } else {
      // It is still being started: that one is closed as soon as it is there.
      this.drop();
      this.finish("stopped");
    }
  }

  use(model: string): void {
    if (!this.connection) return;
    this.changing.push(model);
    this.connection.use(model);
  }

  /** Ends the program, and shows these in the place of what was said: none for a new chat. */
  load(turns: readonly Turn[]): void {
    this.close();
    this.unwell = false;
    this.turns = turns;
    this.nextId = Math.max(-1, ...turns.map(({ id }) => id)) + 1;
    this.tell();
  }

  close(): void {
    const { connection } = this;
    this.drop();
    // Or it would go on saving, unseen, until it has finished.
    if (this.answering && !this.isWaiting) connection?.stop();
    connection?.close();
    if (this.answering) this.finish("stopped", true);
  }

  /** What was suggested here and is not known to be decided. */
  get undecided(): Suggested[] {
    const all = this.turns.flatMap((t) => t.parts).filter((p) => p.kind === "suggested" && !p.decided);
    return [...new Map((all as Suggested[]).map((p) => [p.file, p])).values()];
  }

  decided(file: string, decided: Decided): void {
    this.turns = this.turns.map((turn) =>
      turn.parts.some((p) => isIn(p, file))
        ? { ...turn, parts: turn.parts.map((p) => (isIn(p, file) ? { ...p, decided } : p)) }
        : turn,
    );
    this.tell();
  }

  private read(line: Line): void {
    if (line.type === "control_response") {
      const { subtype, request_id, response } = (line.response ?? {}) as Line & { request_id?: string };
      if (request_id?.startsWith("model-")) {
        const model = this.changing.shift();
        if (model !== undefined) this.news.changed?.(model, subtype === "success");
      }
      if (subtype === "success" && request_id?.startsWith("start-")) this.news.can?.(abilitiesOf(response));
      return;
    }
    if (line.type === OPENED_AS) {
      for (const [id, call] of this.calls)
        if (call.tool === "WebFetch" && call.input.url === line.asked)
          this.calls.set(id, { ...call, input: { ...call.input, url: line.url } });
      return;
    }
    if (line.uuid !== undefined && (line.type === "assistant" || line.type === "user")) {
      if (this.seen.has(line.uuid)) return;
      this.seen.add(line.uuid);
    }
    // Also by itself, when a chat has become too long.
    if (line.type === "system" && line.subtype === "compact_boundary") {
      this.summedUp = true;
      if (this.answering) this.add({ kind: "summed" });
    }
    if (!this.answering) return;
    if (line.parent_tool_use_id) {
      // What a subagent looks at, and not what it says: that is for the assistant.
      const { content } = (line.message ?? {}) as { content?: unknown };
      if (line.type === "assistant" && Array.isArray(content)) this.called(content, true);
      else if (line.type === "user") this.results(content);
      return;
    }
    if (line.type === "system" && line.subtype === "init") {
      const servers = (line.mcp_servers ?? []) as { name?: string; status?: string }[];
      if (servers.some((s) => s.name === "kibako" && s.status === "failed")) {
        this.finish({
          failed:
            "Kibako’s note tools did not start. They need Node 20 or later; install Kibako in this vault again.",
        });
        this.close();
      }
    } else if (line.type === "system" && line.subtype === "status") {
      const isSumming = line.status === "compacting";
      this.change((turn) =>
        isSumming || turn.doing?.kind === "summing"
          ? { ...turn, doing: isSumming ? { kind: "summing" } : undefined }
          : turn,
      );
      this.tellSoon();
    } else if (line.type === "stream_event") this.piece(line.event as Line);
    else if (line.type === "assistant") this.whole((line.message as { content?: Block[] })?.content ?? []);
    else if (line.type === "user") this.results((line.message as { content?: unknown })?.content);
    else if (line.type === "result") {
      const said = [line.result, ...((line.errors as string[] | undefined) ?? [])].filter(Boolean).join("\n");
      if (!this.stopping && line.is_error) {
        // The reason was also said as if it were an answer.
        const isReason = (p: Part) => p.kind === "said" && p.text === said;
        this.change((turn) => ({ ...turn, parts: turn.parts.filter((p) => !isReason(p)) }));
        this.finish({ failed: reasonFor(said) });
      } else this.finish(this.stopping ? "stopped" : "done");
    }
  }

  private piece(event: Line): void {
    if (event.type === "content_block_start") {
      if ((event.content_block as Block)?.type !== "text") return;
      this.inPieces = true;
      this.add({ kind: "said", text: "" });
    } else if (event.type === "content_block_delta") {
      const { type, text = "" } = (event.delta ?? {}) as Block;
      if (type === "text_delta") this.more(text);
    }
  }

  private called(blocks: Block[], isSub = false): void {
    for (const { type, id, name = "", input = {} } of blocks) {
      const isOwn = name.startsWith(TOOL);
      if (type !== "tool_use" || !id || !(isOwn || OTHER_TOOLS.test(name))) continue;
      const tool = isOwn ? name.slice(TOOL.length) : name;
      this.calls.set(id, { tool, input, isSub });
      const wrote = WRITES.test(tool);
      this.change((turn) => ({ ...turn, wrote: turn.wrote || wrote, doing: this.busyWith() }));
      // At once: the words have left the computer, also when nothing comes back.
      const searched = tool === "WebSearch" && didOf(tool, input, "", false);
      if (searched) this.add(searched);
      this.tellSoon();
    }
  }

  /** With its subagents while there are any: what they do in turn goes by too fast to read. */
  private busyWith(): Doing | undefined {
    const own = [...this.calls.values()].filter(({ isSub }) => !isSub);
    const tasks = own.filter(({ tool }) => isSubagent(tool)).map(({ input }) => wordsOf(input.description));
    if (tasks.length > 0) return { kind: "helping", tasks };
    const last = own.at(-1);
    return last && doingOf(last.tool, last.input);
  }

  private whole(blocks: Block[]): void {
    this.called(blocks);
    for (const block of blocks) {
      if (block.type !== "text") continue;
      if (this.inPieces) this.inPieces = false;
      else this.add({ kind: "said", text: block.text ?? "" });
    }
  }

  private results(content: unknown): void {
    if (!Array.isArray(content)) return;
    for (const block of content as (Block & { is_error?: boolean })[]) {
      const call = block.tool_use_id ? this.calls.get(block.tool_use_id) : undefined;
      if (!call || !block.tool_use_id) continue;
      this.calls.delete(block.tool_use_id);
      const did =
        call.tool !== "WebSearch" &&
        didOf(call.tool, call.input, textIn(block.content), block.is_error === true);
      if (did) this.add(did);
    }
    this.change((turn) => ({ ...turn, doing: this.busyWith() }));
    this.tellSoon();
  }

  private change(next: (turn: Turn) => Turn): void {
    const last = this.turns.at(-1);
    if (last) this.turns = [...this.turns.slice(0, -1), next(last)];
  }

  private add(part: Part): void {
    this.change((turn) => ({ ...turn, parts: [...turn.parts, part] }));
    this.tellSoon();
  }

  private more(text: string): void {
    this.change((turn) => {
      const last = turn.parts.at(-1);
      return last?.kind === "said"
        ? { ...turn, parts: [...turn.parts.slice(0, -1), { ...last, text: last.text + text }] }
        : turn;
    });
    this.tellSoon();
  }

  private finish(state: Turn["state"], isClosing = false): void {
    if (state === "stopped" && this.isSent && this.connection)
      this.dropped = this.turns.at(-1)?.parts.length === 0;
    this.change((turn) => ({ ...turn, state, doing: undefined, stopping: false }));
    this.tell();
    if (!isClosing) this.news.ended?.(state);
  }

  /** Words come in many times a second; they are drawn a few times a second. */
  private tellSoon(): void {
    this.telling ??= setTimeout(() => this.tell(), 60);
  }

  private tell(): void {
    if (this.telling) clearTimeout(this.telling);
    this.telling = null;
    for (const listener of this.listeners) listener();
  }
}
