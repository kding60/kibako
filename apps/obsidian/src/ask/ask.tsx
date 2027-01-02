// Kibako AI: a chat about what is open beside it.
import type { Starter } from "@core/vault";
import { buttonClass } from "@core/views";
import { cn } from "cn";
import { Menu, Notice } from "obsidian";
import {
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Icon, KIBAKO_ICON } from "../icon.tsx";
import { Suggestions, titleOf } from "../suggestions.tsx";
import { type Host, pageHref } from "../ui.tsx";
import { Answer } from "./answer.tsx";
import type { Asking, Queued } from "./asking.ts";
import { ToSend, WentAlong } from "./attached.tsx";
import { type Did, type Part, questionsIn, type Turn, turnOf } from "./chat.ts";
import type { Chats } from "./chats.ts";
import type { Powers } from "./claude.ts";
import { answerTo, type Command, commandIn, matching } from "./commands.ts";
import { deleteChats } from "./delete-chats.ts";
import { pastedFiles } from "./files.ts";
import { titleOf as chatTitleOf } from "./history.ts";
import { type OpenNow, titleAt } from "./open-now.ts";
import { Past } from "./past.tsx";
import { lookedFor, offeredFor, type Place, placesIn, without } from "./places.ts";

const SMALL = "h-8 sm:h-7 px-2.5 text-[0.8125rem]";

const NoteLink = ({ path }: { path: string }) => (
  <a className="link" href={pageHref(path)}>
    {titleOf(path)}
  </a>
);

/** What was searched for and read in a row becomes one line. */
type Row =
  | { kind: "said"; text: string }
  | { kind: "summed" }
  | { kind: "looks"; searched: string[]; read: string[] }
  | { kind: "web"; searched: string[]; opened: string[]; tried: string[] }
  | { kind: "helpers"; tasks: string[] }
  | Exclude<Did, { kind: "searched" | "read" | "online" | "opened" | "helped" }>;
type Looking = Extract<Row, { kind: "looks" | "web" | "helpers" }>;
const isActivity = (row: Row): row is Looking =>
  row.kind === "looks" || row.kind === "web" || row.kind === "helpers";
/** Where it goes, and into which list. Subagents look at many things at once, so each kind has one line. */
function lineFor(rows: Row[], made: Looking): Looking {
  for (const row of rows.toReversed()) {
    if (!isActivity(row)) break;
    if (row.kind === made.kind) return row;
  }
  rows.push(made);
  return made;
}

export function rowsOf(parts: readonly Part[]): Row[] {
  const rows: Row[] = [];
  for (const part of parts) {
    if (part.kind === "said") {
      if (part.text.trim() !== "") rows.push(part);
    } else if (part.kind === "searched" || part.kind === "read") {
      const row = lineFor(rows, { kind: "looks", searched: [], read: [] });
      if (row.kind !== "looks") continue;
      if (part.kind === "read") addOnce(row.read, part.note);
      else addOnce(row.searched, part.words);
    } else if (part.kind === "online" || part.kind === "opened") {
      const row = lineFor(rows, { kind: "web", searched: [], opened: [], tried: [] });
      if (row.kind !== "web") continue;
      if (part.kind === "opened") addOnce(part.failed ? row.tried : row.opened, part.address);
      else addOnce(row.searched, part.words);
    } else if (part.kind === "helped") {
      const row = lineFor(rows, { kind: "helpers", tasks: [] });
      if (row.kind === "helpers") row.tasks.push(part.task);
    } else if (!rows.some((row) => isSame(row, part))) rows.push(part);
  }
  return rows;
}
const addOnce = (list: string[], one: string) => {
  if (!list.includes(one)) list.push(one);
};
const isSame = (a: Row, b: Row): boolean =>
  (a.kind === "saved" &&
    b.kind === "saved" &&
    a.note === b.note &&
    a.isNew === b.isNew &&
    a.changed === b.changed) ||
  (a.kind === "suggested" && b.kind === "suggested" && a.file === b.file);

/** The first two, and how many more, which are there when that is pressed. */
function Some({ of, one }: { of: string[]; one: (item: string) => ReactNode }) {
  const [isAll, setAll] = useState(false);
  const shown = isAll ? of : of.slice(0, 2);
  const more = of.length - shown.length;
  return (
    <>
      {shown.map((item, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: items are only ever added at the end
        <Fragment key={at}>
          {at === 0 ? "" : at === of.length - 1 ? " and " : ", "}
          {one(item)}
        </Fragment>
      ))}
      {more > 0 ? (
        <>
          {" and "}
          <button type="button" className="link" aria-expanded={false} onClick={() => setAll(true)}>
            {more} more
          </button>
        </>
      ) : null}
    </>
  );
}

function Looked({ searched, read }: { searched: string[]; read: string[] }) {
  return (
    <Line icon="search">
      {searched.length > 0 ? (
        <>
          Searched for <Some of={searched} one={(words) => `“${words}”`} />
        </>
      ) : null}
      {read.length > 0 ? (
        <>
          {searched.length > 0 ? ", read " : "Read "}
          <Some of={read} one={(path) => <NoteLink path={path} />} />
        </>
      ) : null}
    </Line>
  );
}

const PageLink = ({ address, name }: { address: string; name: string }) => (
  <a className="link" href={address} title={address} target="_blank" rel="noopener noreferrer nofollow">
    {name}
  </a>
);

/** Its site, and the end of its address too when there is another page of that site. */
function nameOfPage(address: string, all: readonly string[]): string {
  const site = siteOf(address);
  if (all.filter((one) => siteOf(one) === site).length < 2) return site;
  const end = address.replace(/^https?:\/\/[^/?#]*|\/+$/gi, "").replace(/^.*\/(?=.)/, "");
  return end === "" ? site : `${site}/…/${end.length > 30 ? `${end.slice(0, 29)}…` : end}`;
}

function Browsed({ searched, opened, tried }: Extract<Row, { kind: "web" }>) {
  const pages = (of: string[]) => (
    <Some
      of={of}
      one={(address) => <PageLink address={address} name={nameOfPage(address, [...opened, ...tried])} />}
    />
  );
  const parts = [
    searched.length > 0 && (
      <Fragment key="searched">
        searched the web for <Some of={searched} one={(words) => `“${words}”`} />
      </Fragment>
    ),
    opened.length > 0 && <Fragment key="opened">opened {pages(opened)}</Fragment>,
    tried.length > 0 && <Fragment key="tried">could not open {pages(tried)}</Fragment>,
  ].filter(Boolean);
  return (
    <Line icon="globe">
      <span className="inline-block first-letter:uppercase">
        {parts.map((part, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: three at most, always in this order
          <Fragment key={at}>
            {at > 0 ? ", " : ""}
            {part}
          </Fragment>
        ))}
      </span>
    </Line>
  );
}

function Line({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <p className="flex gap-2 text-muted-foreground text-xs">
      <Icon name={icon} className="mt-0.5 [&>svg]:size-3.5" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** What can be turned on in a chat, as its menu calls it. */
const POWERS: Record<keyof Powers, { icon: string; name: string; off: string }> = {
  web: { icon: "globe", name: "Web access", off: "No web access" },
  subagents: { icon: "network", name: "Subagents", off: "No subagents" },
};
const ALL_POWERS = ["web", "subagents"] as const;

const DECIDED = {
  approved: { icon: "check", word: "Approved" },
  rejected: { icon: "x", word: "Rejected" },
  elsewhere: { icon: "pencil", word: "Suggested" },
};

function Deed({ did }: { did: Exclude<Row, { kind: "said" }> }) {
  if (did.kind === "looks") return <Looked searched={did.searched} read={did.read} />;
  if (did.kind === "web") return <Browsed {...did} />;
  if (did.kind === "helpers")
    return (
      <Line icon={POWERS.subagents.icon}>
        {did.tasks.length === 1 ? "A subagent" : `${did.tasks.length} subagents`} looked into{" "}
        <Some of={did.tasks} one={(task) => `“${task}”`} />
      </Line>
    );
  if (did.kind === "summed")
    return <Line icon="check">Summed up what was said, so there is room for more</Line>;
  if (did.kind === "saved")
    return (
      <Line icon="check">
        {did.isNew ? "Saved " : did.changed ? "Changed " : "Added to "}
        <NoteLink path={did.note} />
      </Line>
    );
  const { icon, word } = DECIDED[did.decided ?? "elsewhere"];
  return (
    <Line icon={icon}>
      {word} {did.deletes ? "deleting " : "a change to "}
      {/* What was deleted can't be opened. */}
      {did.deletes && did.decided === "approved" ? titleOf(did.note) : <NoteLink path={did.note} />}
      {did.decided === "elsewhere" ? ", decided outside this chat" : null}
    </Line>
  );
}

const busyWith = (doing: Turn["doing"]): string =>
  doing?.kind === "read"
    ? `Reading ${titleOf(doing.note)}…`
    : doing?.kind === "searched"
      ? `Searching for “${doing.words}”…`
      : doing?.kind === "online"
        ? `Searching the web for “${doing.words}”…`
        : doing?.kind === "opened"
          ? `Opening ${siteOf(doing.address)}…`
          : doing?.kind === "helping"
            ? `${doing.tasks.length === 1 ? "A subagent is" : `${doing.tasks.length} subagents are`} at work: ${doing.tasks.map((task) => `“${task}”`).join(", ")}…`
            : doing?.kind === "writing"
              ? "Writing it in your notes…"
              : doing?.kind === "summing"
                ? "Summing up the chat…"
                : "Thinking…";

/** Such as example.com. */
const siteOf = (address: string) => address.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/[/?#].*$/, "");

const UNDER = "h-6 w-7 px-0 sm:h-6 [&_svg]:size-3.5";

/** The answer as it was written, for a note or anywhere else. */
function Copy({ rows }: { rows: readonly Row[] }) {
  const [copied, setCopied] = useState(false);
  const text = rows.flatMap((row) => (row.kind === "said" ? [row.text.trim()] : [])).join("\n\n");
  useEffect(() => {
    if (!copied) return;
    const over = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(over);
  }, [copied]);
  if (text === "") return null;
  return (
    <button
      type="button"
      className={cn(buttonClass.quiet, UNDER)}
      aria-label={copied ? "Copied" : "Copy the answer"}
      onClick={(event) => {
        // The window this is in: another one may not write there.
        const { defaultView } = event.currentTarget.ownerDocument;
        void defaultView?.navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => new Notice("The answer could not be copied"),
        );
      }}
    >
      <Icon name={copied ? "check" : "copy"} />
    </button>
  );
}

function Exchange({
  host,
  asking,
  turns,
  answers,
  toBox,
  askAgain,
}: {
  host: Host;
  asking: Asking;
  turns: readonly Turn[];
  /** To one question: more than one when it was asked again. */
  answers: [Turn, ...Turn[]];
  toBox: () => void;
  askAgain: () => void;
}) {
  const turn = asking.shownOf(answers);
  const newest = answers.at(-1) ?? turn;
  const command = commandIn(turn.asked)?.name;
  const rows = rowsOf(turn.parts).map((row) =>
    command && row.kind === "said" ? { ...row, text: answerTo(command, row.text) } : row,
  );
  const before = turns[turns.indexOf(answers[0]) - 1];
  const waiting = host.store.suggestions.filter((s) => {
    const from = turnOf(turns, s.file);
    return from !== undefined && answers.includes(from);
  });
  const { state } = turn;
  const failed = typeof state === "object" ? state.failed : null;
  const isLast = newest === turns.at(-1);
  const isNews = turn.about !== "" && turn.about !== before?.about;
  const again =
    isLast && !command && !newest.wrote ? (
      <button
        type="button"
        className={cn(buttonClass.quiet, UNDER)}
        aria-label="Ask again"
        onClick={askAgain}
      >
        <Icon name="rotate-ccw" />
      </button>
    ) : null;
  const others =
    answers.length > 1 ? (
      <Others answers={answers} shown={turn} show={(one) => asking.keep(answers, one)} />
    ) : null;
  return (
    <li className="space-y-3">
      <div className="flex flex-col items-end gap-1">
        <WentAlong files={turn.files} />
        {turn.asked === "" ? null : (
          <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm bg-secondary px-3.5 py-2">
            {turn.asked}
          </p>
        )}
        {/* Only when it is about something else than the question before it. */}
        {isNews ? (
          <p className="max-w-[88%] line-clamp-2 break-words text-right text-muted-foreground text-xs">
            About {turn.about}
          </p>
        ) : null}
      </div>
      {rows.map((row, at) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are only ever added at the end
        if (row.kind === "said") return <Answer key={at} text={row.text} />;
        // Its own notice below says it.
        if (row.kind === "suggested" && !row.decided && waiting.some((s) => s.file === row.file)) return null;
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are only ever added at the end
        return <Deed key={at} did={row} />;
      })}
      {state === "done" ? (
        // An older one's is in the space before the next question.
        <div
          className={cn(
            "kibako-ask-under mt-1! -ml-1.5 flex empty:hidden",
            !isLast && waiting.length === 0 && "-mb-6",
          )}
        >
          <Copy rows={rows} />
          {again}
          {others}
        </div>
      ) : null}
      <Suggestions
        host={host}
        items={waiting}
        brief
        onNone={toBox}
        onDecided={({ file, note, change }, approved) =>
          asking.decided({ file, note, deletes: !change }, approved ? "approved" : "rejected")
        }
      />
      {state === "answering" && (turn.stopping || turn.doing || rows.at(-1)?.kind !== "said") ? (
        <p className="kibako-ask-busy text-muted-foreground text-xs">
          {turn.stopping ? "Stopping…" : command && !turn.doing ? "Looking it up…" : busyWith(turn.doing)}
        </p>
      ) : null}
      {state === "stopped" ? (
        <div className="flex h-6 items-center gap-1 text-muted-foreground text-xs">
          Stopped.
          {again}
          {others}
        </div>
      ) : null}
      {failed === null ? null : (
        <div className="space-y-2">
          <div role="alert" className="text-destructive text-sm">
            <Answer text={failed} />
          </div>
          {turn.wrote ? (
            <p className="text-muted-foreground text-xs">
              Something may have been saved before that. Look at the note before you ask again.
            </p>
          ) : isLast ? (
            <button type="button" className={cn(buttonClass.outline, SMALL)} onClick={askAgain}>
              Ask again
            </button>
          ) : null}
          {others}
        </div>
      )}
    </li>
  );
}

/** Goes through the answers to a question that was asked again. */
function Others({
  answers,
  shown,
  show,
}: {
  answers: readonly Turn[];
  shown: Turn;
  show: (one: Turn) => void;
}) {
  const at = answers.indexOf(shown);
  const to = (one: Turn | undefined, label: string, icon: string) => (
    <button
      type="button"
      className={cn(buttonClass.quiet, UNDER, "w-6")}
      aria-label={label}
      // Not `disabled`, which would lose the keyboard its place at either end.
      aria-disabled={!one}
      onClick={() => one && show(one)}
    >
      <Icon name={icon} className={one ? undefined : "opacity-40"} />
    </button>
  );
  return (
    <span className="flex items-center text-muted-foreground text-xs tabular-nums">
      {to(answers[at - 1], "Answer before", "chevron-left")}
      <span aria-live="polite">
        {at + 1} of {answers.length}
      </span>
      {to(answers[at + 1], "Next answer", "chevron-right")}
    </span>
  );
}

/** A question that waits for the answers to those before it. */
function Waiting({
  one,
  isFirst,
  about,
  now,
  remove,
}: {
  one: Queued;
  isFirst: boolean;
  about: string | null;
  now: () => void;
  remove: () => void;
}) {
  return (
    <li className="flex flex-col items-end gap-0.5">
      <WentAlong files={one.files} />
      {one.asked === "" ? null : (
        <p className="line-clamp-4 max-w-[88%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm border border-input border-dashed px-3.5 py-2 text-muted-foreground">
          {one.asked}
        </p>
      )}
      <div className="flex max-w-full items-center text-muted-foreground text-xs">
        <span className="mr-1 truncate">
          {isFirst ? "Up next" : "Then"}
          {about ? `, about ${about}` : null}
        </span>
        <button
          type="button"
          className={cn(buttonClass.quiet, "h-6 shrink-0 px-1.5 text-xs sm:h-6")}
          onClick={now}
        >
          Send now
        </button>
        <button type="button" className={cn(buttonClass.quiet, UNDER)} aria-label="Remove" onClick={remove}>
          <Icon name="x" />
        </button>
      </div>
    </li>
  );
}

const iconOf = (open: OpenNow): string =>
  open.kind === "ordinary" ? "file-text" : (open.type.icon ?? "file-text");

const CHIP =
  "flex h-7 min-w-0 items-center gap-1.5 rounded-md border px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What goes along with the next question. Pressed, it stays out, or comes along after all. */
function Along({ open, shared, share }: { open: OpenNow; shared: boolean; share: (along: boolean) => void }) {
  return (
    <button
      type="button"
      className={cn(
        CHIP,
        shared
          ? "border-transparent bg-foreground/6 text-foreground hover:bg-foreground/10"
          : "border-input border-dashed text-muted-foreground hover:text-foreground",
      )}
      aria-label={
        shared
          ? `${open.title} goes along with your question. Leave it out`
          : `${open.title} does not go along with your question. Share it`
      }
      onClick={() => share(!shared)}
    >
      <Icon name={shared ? iconOf(open) : "plus"} className="[&>svg]:size-3.5" />
      <span className="truncate">{shared ? open.title : `Share ${open.title}`}</span>
      {shared ? <Icon name="x" className="text-muted-foreground [&>svg]:size-3.5" /> : null}
    </button>
  );
}

/**
 * Keeps the end in sight, whatever makes the chat longer, while the person has not scrolled away from it. `away`
 * is that they have.
 */
function useEnd() {
  const all = useRef<HTMLDivElement>(null);
  const held = useRef(true);
  const [away, setAway] = useState(false);
  const toEnd = useCallback(() => {
    const pane = all.current?.closest<HTMLElement>(".kibako-pane");
    held.current = true;
    setAway(false);
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, []);
  const toTop = useCallback(() => {
    const pane = all.current?.closest<HTMLElement>(".kibako-pane");
    held.current = false;
    if (pane) pane.scrollTop = 0;
  }, []);
  useEffect(() => {
    const el = all.current;
    const pane = el?.closest<HTMLElement>(".kibako-pane");
    if (!el || !pane) return;
    let top = pane.scrollTop;
    const look = () => {
      const left = pane.scrollHeight - pane.scrollTop - pane.clientHeight;
      // Any way up lets go of the end. A chat that became shorter moves up too, but is at its end.
      if (pane.scrollTop < top && left > 1) held.current = false;
      else if (left < 40) held.current = true;
      top = pane.scrollTop;
      setAway(!held.current);
    };
    pane.addEventListener("scroll", look, { passive: true });
    const grown = new ResizeObserver(() => {
      if (pane.scrollHeight <= pane.clientHeight) held.current = true;
      if (held.current) pane.scrollTop = pane.scrollHeight;
      setAway(!held.current);
    });
    grown.observe(el);
    grown.observe(pane);
    return () => {
      pane.removeEventListener("scroll", look);
      grown.disconnect();
    };
  }, []);
  return { all, away, toEnd, toTop };
}

/** How much of the pane's bottom Obsidian's status bar covers: it lies over whichever pane is in that corner. */
function useCovered(within: RefObject<HTMLElement | null>): number {
  const [covered, setCovered] = useState(0);
  const measure = useCallback(() => {
    const pane = within.current?.closest<HTMLElement>(".kibako-pane");
    const bar = pane?.ownerDocument.querySelector<HTMLElement>(".status-bar");
    if (!pane) return;
    const a = pane.getBoundingClientRect();
    const b = bar?.getBoundingClientRect();
    const beside = !b || b.width === 0 || b.left >= a.right || b.right <= a.left || b.top >= a.bottom;
    setCovered(beside || a.height === 0 ? 0 : Math.ceil(a.bottom - b.top));
  }, [within]);
  // Drawn again whenever the panes are arranged anew, which can leave this one its size.
  useEffect(measure);
  useEffect(() => {
    const pane = within.current?.closest<HTMLElement>(".kibako-pane");
    const bar = pane?.ownerDocument.querySelector<HTMLElement>(".status-bar");
    const changed = new ResizeObserver(measure);
    if (pane) changed.observe(pane);
    if (bar) changed.observe(bar);
    return () => changed.disconnect();
  }, [within, measure]);
  return covered;
}

const ICON_BUTTON = "size-8 px-0 sm:h-8 [&_svg]:size-4";

interface Shown {
  host: Host;
  chats: Chats;
  open: OpenNow | null;
}
/** Another page begins anew with its own chat: what was being chosen, and how far it was scrolled, is of the one before. */
export function Ask(props: Shown) {
  const visit = useSyncExternalStore(props.chats.onChange, () => props.chats.visit);
  return <Panel key={visit} {...props} />;
}

function Panel({ host: plugin, chats, open }: Shown) {
  // A note's name on a suggestion is a button. What is suggested stays beside the note, to be decided.
  const host = useMemo(
    (): Host => ({
      ...plugin,
      openPage: (path, pane) => {
        chats.follow();
        plugin.openPage(path, pane);
      },
      openChange: (suggestion, pane) => {
        chats.follow();
        plugin.openChange(suggestion, pane);
      },
    }),
    [plugin, chats],
  );
  const asking = useSyncExternalStore(chats.onChange, () => chats.shown);
  const { chat } = asking;
  const turns = useSyncExternalStore(chat.subscribe, chat.shown);
  const words = useSyncExternalStore(asking.onChange, () => asking.words);
  const [, redraw] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const { all, away, toEnd, toTop } = useEnd();
  const covered = useCovered(all);
  const last = turns.at(-1)?.state;
  const answering = last === "answering";
  const shared = open !== null && asking.shares(open);
  const starters: Starter[] =
    open === null || open.kind === "ordinary" || !shared ? [] : open.type.ask[open.kind];
  /** Where what the person writes goes next, after something was put in the box for them. */
  const put = useRef<number | null>(null);
  const [caret, setCaret] = useState(0);
  const [puts, setPuts] = useState(0);
  const model = useSyncExternalStore(asking.onChange, () => asking.model);
  const models = useSyncExternalStore(asking.onChange, () => asking.models);
  useSyncExternalStore(asking.onChange, () => asking.showing);
  const questions = questionsIn(turns);
  const queue = useSyncExternalStore(asking.onChange, () => asking.queue);
  const past = useSyncExternalStore(chats.onChange, () => chats.past);
  useSyncExternalStore(chats.onChange, () => chats.answering);
  const { elsewhere } = chats;
  const files = useSyncExternalStore(asking.onChange, () => asking.files);
  const reading = useSyncExternalStore(asking.onChange, () => asking.reading);
  const powers = useSyncExternalStore(asking.onChange, () => asking.powers);
  /** Said only when it is not as the settings have it. */
  const unusual = ALL_POWERS.filter((power) => powers[power] !== asking.usual[power]);
  /** What was turned on or off last, for a screen reader: the keyboard stays in the box. */
  const [turned, setTurned] = useState("");
  const isReading = reading.length > 0;
  const picker = useRef<HTMLInputElement>(null);
  /** Files are held over the panel. */
  const [isOver, setOver] = useState(false);
  const [isLooking, setLooking] = useState(false);
  useLayoutEffect(() => {
    if (isLooking) toTop();
  }, [isLooking, toTop]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [isHidden, setHidden] = useState(false);
  const commandsOf = (written: string) =>
    matching(written, {
      starters,
      models,
      model,
      commands: asking.commands,
      hasChat: turns.length > 0,
      powers,
    });
  const sought = isHidden ? null : lookedFor(words, caret, asking.known);
  /** Read once for each @, not at every key. */
  const places = useRef<{ at: number; all: Place[]; of: string; offered: Place[] } | null>(null);
  if (!sought) places.current = null;
  else if (places.current?.at !== sought.at)
    places.current = { at: sought.at, all: asking.places(), of: "", offered: [] };
  const of = sought && `${sought.query}@${sought.after?.name ?? ""}`;
  // Nor again for every word of an answer that comes in meanwhile.
  if (sought && of && places.current && places.current.of !== of) {
    places.current.of = of;
    places.current.offered = offeredFor(places.current.all, sought, 8);
  }
  const options: Option[] = isHidden
    ? []
    : sought
      ? (places.current?.offered ?? []).map((place) => ({
          key: `${place.kind} ${place.path}`,
          name: place.name,
          about: place.about,
          icon: place.icon,
          pick: () => add(place, sought),
        }))
      : commandsOf(words).map((command) => ({
          key: `${command.kind} ${command.name}`,
          name: command.kind === "use" ? command.name : `/${command.name}`,
          about: command.does,
          now: command.kind === "use" && command.now,
          pick: () => pick(command),
        }));
  // By what it is, not by its place: the list changes by itself when an answer is done.
  const pointed = chosen === null ? -1 : options.findIndex(({ key }) => key === chosen);
  const at = Math.max(pointed === -1 ? options.findIndex(({ now }) => now) : pointed, 0);
  const first = options[0]?.key;
  const isModels = options.some(({ now }) => now);
  // What Enter would do stays what it was when the list came up.
  useEffect(() => {
    if (chosen === null && first !== undefined && !isModels) setChosen(first);
  }, [chosen, first, isModels]);
  const write = (text: string, to = text.length) => {
    asking.write(text);
    setCaret(to);
    setChosen(null);
    setHidden(false);
    // It takes a second to start: by the time the question is written it is there.
    if (text !== "") void chat.warm();
  };
  /** Writes it for the person, who goes on after it. */
  const putIn = (text: string, to = text.length) => {
    put.current = to;
    setPuts((n) => n + 1);
    write(text, to);
  };
  // A command takes nothing along.
  const added = commandIn(words) ? [] : placesIn(words, asking.known);
  const isAdded =
    open !== null &&
    added.some(({ kind, path }) =>
      kind === "folder" ? open.path.startsWith(`${path}/`) : open.path === path,
    );
  const add = (place: Place, { at: from }: { at: number }) => {
    asking.pick(place);
    const before = `${words.slice(0, from)}@${place.name} `;
    putIn(before + words.slice(caret).replace(/^ /, ""), before.length);
    toBox();
  };
  /** As if the person had typed it. */
  const typeAt = () => {
    const before = words.slice(0, caret);
    const from = /(?:^|\s)$/.test(before) ? before : `${before} `;
    putIn(`${from}@${words.slice(caret)}`, from.length + 1);
    toBox();
  };
  const turn = (power: keyof Powers, isOn: boolean) => {
    asking.allow(power, isOn);
    setTurned(`${POWERS[power].name}: ${isOn ? "on" : "off"} in this chat`);
    toBox();
  };
  const chooseWhat = (button: HTMLElement) => {
    const { left, top } = button.getBoundingClientRect();
    const menu = new Menu()
      // The computer's own menu doesn't count as a press, without which no files can be chosen.
      .setUseNativeMenu(false)
      .addItem((item) => item.setTitle("Notes or folders").setIcon("at-sign").onClick(typeAt))
      .addItem((item) =>
        item
          .setTitle("Pictures or files…")
          .setIcon("paperclip")
          .onClick(() => picker.current?.click()),
      )
      .addSeparator();
    for (const power of ALL_POWERS)
      menu.addItem((item) =>
        item
          .setTitle(`${POWERS[power].name} in this chat`)
          .setIcon(POWERS[power].icon)
          .setChecked(powers[power])
          .onClick(() => turn(power, !powers[power])),
      );
    menu.showAtPosition({ x: left, y: top }, button.ownerDocument);
  };
  const toBox = useCallback(() => box.current?.focus(), []);

  const isEmpty = words.trim() === "" && files.length === 0;
  const attach = async (given: readonly File[]) => {
    if (given.length === 0) return;
    toBox();
    void chat.warm();
    const wrong: string[] = [];
    await asking.attach(given, (why) => void wrong.push(why));
    if (wrong.length > 0) {
      const more = wrong.length - 3;
      const last = more > 0 ? [`${more} more could not be added.`] : [];
      new Notice([...wrong.slice(0, 3), ...last].join("\n"), 10_000);
    }
  };
  const isFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  /** Anywhere on the panel. Obsidian would open them, or put them in a note. */
  const dropping = {
    onDragOver: (event: DragEvent) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      setOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      void attach([...event.dataTransfer.files]);
    },
  };

  const send = (asked: string) => {
    toEnd();
    void asking.say(asked.trim());
  };
  const sendWhenRead = (say: string | null) => {
    toEnd();
    asking.sayWhenRead(say);
  };
  const pick = (command: Command) => {
    write("");
    if (command.kind === "say") start(command.starter, "");
    else if (command.kind === "new") restart();
    else if (command.kind === "history") return setLooking(true);
    else if (command.kind === "use") asking.use(command.model.id);
    else if (command.kind === "power") turn(command.power, !command.isOn);
    else if (command.kind === "run") send(`/${command.name}`);
    else {
      putIn("/model ");
    }
    toBox();
  };
  const restart = () => {
    chats.startAnew();
    toEnd();
    toBox();
  };
  /** The box is there again only once this is drawn. */
  const back = () => {
    setLooking(false);
    toEnd();
    setPuts((n) => n + 1);
  };
  const submit = () => {
    const pointedAt = options[at];
    if (pointedAt) return pointedAt.pick();
    const written = words.trim().toLowerCase();
    const whole = commandsOf(written).find(
      (c) => c.kind !== "use" && (written === `/${c.name}` || (c.kind === "new" && written === "/clear")),
    );
    if (whole) return pick(whole);
    // "/web who made this?" is a question for which it is turned on.
    const [, power, question] = /^\/(web|subagents)\s+(\S[\s\S]*)$/i.exec(words.trim()) ?? [];
    if (power && question) {
      turn(power.toLowerCase() as keyof Powers, true);
      // Files that are still being read go with it.
      if (isReading) {
        putIn(question);
        sendWhenRead(null);
        return;
      }
      send(question);
      write("");
      return;
    }
    if (isReading) {
      sendWhenRead(null);
      return;
    }
    if (isEmpty) return;
    send(words);
    write("");
    toBox();
  };
  const askAgain = () => {
    toEnd();
    void asking.askAgain();
    toBox();
  };
  const start = ({ say, finish }: Starter, written = words) => {
    if (!finish && isReading) sendWhenRead(say);
    else if (!finish) send(say);
    else {
      // Also before what is written already, such as an answer that was pasted first.
      putIn(`${say} ${written.trim()}`);
    }
    toBox();
  };
  // Once the new words are in the box, or the box is there again.
  useEffect(() => {
    if (puts > 0 && put.current === null) box.current?.focus();
    if (put.current !== null) box.current?.setSelectionRange(put.current, put.current);
    put.current = null;
  }, [puts]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const option = options[at];
    if (option && ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key) && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") setHidden(true);
      else if (event.key === "Enter" || event.key === "Tab") option.pick();
      else {
        const next = options.at((at + (event.key === "ArrowDown" ? 1 : -1)) % options.length);
        if (next) setChosen(next.key);
      }
    } else if (event.key === "Escape" && answering) {
      event.preventDefault();
      event.stopPropagation();
      // Held down, it would also stop the next one.
      if (!event.repeat) chat.stop();
    } else if (event.key === "ArrowUp" && words === "" && turns.length > 0) {
      event.preventDefault();
      // What has not gone yet is taken back, to be changed.
      const waiting = queue.at(-1);
      // Both together may be more than fits in one question.
      if (waiting && waiting.files.length > 0 && files.length > 0) return;
      putIn(waiting ? asking.takeBack(waiting.id) : (turns.at(-1)?.asked ?? ""));
      // A command from before is there to be sent again, not to choose another.
      setHidden(true);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };
  const onLink = (event: MouseEvent) => {
    if ((event.target as Element).closest?.("a:not([target])")) chats.follow();
  };
  if (isLooking)
    return (
      <div ref={all} className="min-h-full px-4 text-foreground">
        <Past
          chats={past}
          now={asking.id}
          isAnswering={(id) => chats.isAnswering(id)}
          covered={covered}
          open={(id) => {
            chats.open(id);
            back();
          }}
          remove={(id) => deleteChats(chats, [id])}
          settings={chats.keeps ? null : host.openSettings}
          close={back}
        />
      </div>
    );
  return (
    <div
      ref={all}
      className="flex min-h-full flex-col px-4 text-foreground"
      // Before the link is followed.
      onClickCapture={onLink}
      onAuxClickCapture={onLink}
      {...dropping}
    >
      <div className="kibako-ask-paper kibako-ask-top sticky top-0 z-10 -mx-4 flex h-11 shrink-0 items-center gap-0.5 pr-2.5 pl-4">
        {/* Before a question there is a heading below. */}
        {turns.length === 0 ? null : (
          <h2 className="truncate font-medium text-muted-foreground text-xs">
            {/* The first question is still right below it when it is the only one. */}
            {questions.length > 1 ? chatTitleOf({ turns }) : <span className="sr-only">Kibako AI</span>}
          </h2>
        )}
        <span className="grow" />
        <button
          type="button"
          className={cn(buttonClass.quiet, ICON_BUTTON, "shrink-0")}
          aria-label="Chats"
          onClick={() => setLooking(true)}
        >
          <Icon name="history" />
        </button>
        {turns.length > 0 ? (
          <button
            type="button"
            className={cn(buttonClass.quiet, ICON_BUTTON, "shrink-0")}
            aria-label="New chat"
            onClick={restart}
          >
            <Icon name="square-pen" />
          </button>
        ) : null}
      </div>
      {turns.length === 0 ? (
        <Start open={shared ? open : null} />
      ) : (
        <>
          <ol aria-label="Chat" className="kibako-ask-chat m-0 grow list-none space-y-7 p-0 pt-2">
            {questions.map((answers) => (
              <Exchange
                key={`${asking.id} ${answers[0].id}`}
                host={host}
                asking={asking}
                turns={turns}
                answers={answers}
                toBox={toBox}
                askAgain={askAgain}
              />
            ))}
          </ol>
          {queue.length > 0 ? (
            <ul aria-label="Up next" className="kibako-ask-chat m-0 mt-7 list-none space-y-3 p-0">
              {queue.map((one, n) => (
                <Waiting
                  key={one.id}
                  one={one}
                  isFirst={n === 0}
                  // Only when it is about something else than what is open now.
                  about={one.open && one.open.path !== open?.path ? one.open.title : null}
                  now={() => {
                    asking.sayNow(one.id);
                    toBox();
                  }}
                  remove={() => {
                    asking.unsay(one.id);
                    toBox();
                  }}
                />
              ))}
            </ul>
          ) : null}
        </>
      )}
      <p role="status" className="sr-only">
        {turned}
      </p>
      <p role="status" className="sr-only">
        {/* What went wrong says so itself. */}
        {answering
          ? `Claude is answering${queue.length > 0 ? `, ${queue.length} more to go` : ""}`
          : last === "done"
            ? "Claude has answered"
            : last === "stopped"
              ? "Stopped"
              : ""}
      </p>
      <div
        className="kibako-ask-paper sticky bottom-0 -mx-4 mt-5 px-3 pt-2"
        style={{ paddingBottom: covered + 12 }}
      >
        {away ? (
          <button
            type="button"
            className={cn(buttonClass.outline, ICON_BUTTON, "absolute right-4 bottom-full mb-2 rounded-lg")}
            aria-label="Go to the end of the chat"
            onClick={() => {
              toEnd();
              toBox();
            }}
          >
            <Icon name="arrow-down" />
          </button>
        ) : null}
        {elsewhere && turns.length > 0 ? (
          <p className="mb-2 px-1 text-muted-foreground text-xs">
            This chat began {asking.page === null ? "with no page open" : `on ${titleAt(asking.page)}`}.{" "}
            <button
              type="button"
              className="link"
              onClick={() => {
                chats.showOwn();
                toBox();
              }}
            >
              {elsewhere.to === null ? "Open the chat without a page" : `Open the chat of ${elsewhere.to}`}
            </button>
          </p>
        ) : null}
        {starters.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {starters.map((starter) => (
              <button
                key={starter.label}
                type="button"
                className={cn(buttonClass.quiet, SMALL, "rounded-lg border-border hover:border-input")}
                onClick={() => start(starter)}
              >
                {/* The dots: there is more to write before it goes. */}
                {starter.finish ? `${starter.label}…` : starter.label}
              </button>
            ))}
          </div>
        ) : null}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: only a bigger target for the box, which has the keyboard */}
        <form
          className={cn(
            "relative cursor-text rounded-xl border border-border bg-card shadow-(--shadow-card) transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:shadow-(--shadow-card-hover)",
            isOver && "border-ring ring-2 ring-ring",
          )}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          onClick={(event) => {
            if (!(event.target as Element).closest("button, textarea")) toBox();
          }}
        >
          {options.length > 0 ? (
            <Options
              label={sought ? "Notes and folders" : "Commands"}
              of={options}
              at={at}
              point={setChosen}
            />
          ) : null}
          {unusual.length > 0 || asking.isLater ? (
            <ul aria-label="Only in this chat" className="m-0 flex list-none flex-wrap gap-1 p-1.5 pb-0">
              {unusual.map((power) => (
                <li key={power} className="flex min-w-0">
                  <button
                    type="button"
                    className={cn(
                      CHIP,
                      powers[power]
                        ? "border-transparent bg-foreground/6 text-foreground hover:bg-foreground/10"
                        : "border-input border-dashed text-muted-foreground hover:text-foreground",
                    )}
                    aria-label={`${POWERS[power].name}: ${powers[power] ? "on in this chat. Turn off" : "off in this chat. Turn on"}`}
                    onClick={() => turn(power, !powers[power])}
                  >
                    <Icon name={POWERS[power].icon} className="[&>svg]:size-3.5" />
                    <span className="truncate">{powers[power] ? POWERS[power].name : POWERS[power].off}</span>
                    <Icon name="x" className="text-muted-foreground [&>svg]:size-3.5" />
                  </button>
                </li>
              ))}
              {asking.isLater ? (
                <li className="self-center px-1 text-muted-foreground text-xs">From your next question</li>
              ) : null}
            </ul>
          ) : null}
          <ToSend
            files={files}
            reading={reading}
            leave={({ id }) => {
              asking.detach(id);
              toBox();
            }}
          />
          {added.length > 0 ? (
            <ul aria-label="Added" className="m-0 flex list-none flex-wrap gap-1 p-1.5 pb-0">
              {added.map((place) => (
                <li key={place.path} className="flex min-w-0">
                  <button
                    type="button"
                    className={cn(
                      CHIP,
                      "border-transparent bg-foreground/6 text-foreground hover:bg-foreground/10",
                    )}
                    aria-label={`${place.name} goes along with your question. Leave it out`}
                    onClick={() => {
                      putIn(without(words, place, asking.known));
                      toBox();
                    }}
                  >
                    <Icon name={place.icon} className="[&>svg]:size-3.5" />
                    <span className="truncate">{place.name}</span>
                    <Icon name="x" className="text-muted-foreground [&>svg]:size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <textarea
            ref={box}
            rows={1}
            value={words}
            role="combobox"
            aria-label="Ask Kibako AI"
            aria-expanded={options.length > 0}
            aria-autocomplete="list"
            aria-controls={OPTIONS}
            aria-activedescendant={options.length > 0 ? `${OPTIONS}-${at}` : undefined}
            placeholder={
              isOver
                ? "Drop to add to your question"
                : turns.length === 0
                  ? "Ask, @ to add notes, / for commands"
                  : answering
                    ? "Ask the next question"
                    : "Reply"
            }
            onChange={(event) => write(event.target.value, event.target.selectionStart)}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              const pasted = pastedFiles(event.clipboardData);
              if (pasted.length === 0) return;
              event.preventDefault();
              void attach(pasted);
            }}
            onFocus={() => setHidden(false)}
            onBlur={() => setHidden(true)}
          />
          <div className="flex items-center justify-between gap-2 p-1.5">
            <span className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                className={cn(buttonClass.quiet, "size-7 shrink-0 px-0 sm:h-7")}
                aria-label="Add to your question, or turn something on"
                aria-haspopup="menu"
                // Or the box loses the focus, and with it where the caret was.
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => chooseWhat(event.currentTarget)}
              >
                <Icon name="plus" className="[&>svg]:size-4" />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                aria-hidden
                onChange={({ currentTarget }) => {
                  void attach([...(currentTarget.files ?? [])]);
                  // Or the same one can't be chosen again.
                  currentTarget.value = "";
                }}
              />
              {/* Not that it stays out, when it goes along with what was added. */}
              {open && (shared || !isAdded) ? (
                <Along
                  open={open}
                  shared={shared}
                  share={(along) => {
                    asking.share(open, along);
                    redraw((n) => n + 1);
                  }}
                />
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              <ModelButton asking={asking} />
              {answering ? (
                <button
                  type="button"
                  className={cn(buttonClass.outline, ICON_BUTTON)}
                  aria-label={queue.length > 0 ? "Stop, and go on with the next question" : "Stop"}
                  onClick={() => {
                    chat.stop();
                    toBox();
                  }}
                >
                  <Icon name="square" className="[&>svg]:size-3" />
                </button>
              ) : null}
              {answering && isEmpty ? null : (
                <button
                  type="submit"
                  disabled={isEmpty && !isReading}
                  className={cn(
                    isEmpty ? [buttonClass.quiet, "bg-foreground/6"] : buttonClass.primary,
                    ICON_BUTTON,
                  )}
                  aria-label={answering ? "Ask after this answer" : "Ask"}
                >
                  <Icon name="arrow-up" />
                </button>
              )}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}

const OPTIONS = "kibako-ask-options";
interface Option {
  key: string;
  name: string;
  about: string;
  icon?: string;
  /** Chosen already. */
  now?: boolean;
  pick: () => void;
}

/** What "/" and "@" offer, above the box. The keys that move in it stay with the box. */
function Options({
  label,
  of,
  at,
  point,
}: {
  label: string;
  of: readonly Option[];
  at: number;
  point: (key: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView?.({ block: "nearest" });
  }, [at]);
  return (
    <div
      ref={list}
      id={OPTIONS}
      role="listbox"
      aria-label={label}
      className="absolute -inset-x-px bottom-full z-20 mb-2 max-h-72 cursor-default overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-(--shadow-card-hover)"
    >
      {of.map(({ key, name, about, icon, now, pick }, n) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents: the box has the keyboard
        // biome-ignore lint/a11y/useFocusableInteractive: the box keeps the focus
        <div
          key={key}
          id={`${OPTIONS}-${n}`}
          role="option"
          aria-selected={n === at}
          className={cn("flex items-center gap-2 rounded-lg px-2.5 py-1.5", n === at && "bg-foreground/6")}
          // Or the box would lose the focus.
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => {
            if (n !== at) point(key);
          }}
          onClick={pick}
        >
          {icon ? <Icon name={icon} className="shrink-0 text-muted-foreground [&>svg]:size-3.5" /> : null}
          <span className={cn("font-medium text-sm", icon ? "min-w-0 truncate" : "shrink-0")}>{name}</span>
          <span
            className={cn(
              "truncate text-muted-foreground text-xs",
              icon ? "ml-auto max-w-[45%] shrink-0" : "min-w-0 grow",
            )}
          >
            {about}
          </span>
          {now ? (
            <>
              <Icon name="check" className="[&>svg]:size-3.5" />
              <span className="sr-only">Answers now</span>
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Before the first question: what it would be about. */
function Start({ open }: { open: OpenNow | null }) {
  return (
    <div className="flex grow flex-col items-center justify-center px-3 pt-10 pb-4 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-xl border border-border bg-card text-primary shadow-(--shadow-card)">
        <Icon name={open ? iconOf(open) : KIBAKO_ICON} className="[&>svg]:size-5" />
      </span>
      <h2 className="line-clamp-3 text-balance font-semibold text-foreground text-lg leading-snug tracking-tight">
        Ask about {open ? open.title : "your notes"}
      </h2>
      <p className="mt-1.5 max-w-[17rem] text-balance text-muted-foreground text-sm">
        Or say what to save. Claude asks before it changes or deletes anything.
      </p>
    </div>
  );
}

/** Which Claude answers from the next question on, of those that Claude Code has for this account. */
function ModelButton({ asking }: { asking: Asking }) {
  const name = useSyncExternalStore(asking.onChange, () => asking.nameOf(asking.model));
  const choose = async (button: HTMLElement) => {
    // Only the very first time is there no list yet.
    if (!asking.isListed)
      await Promise.race([asking.listed(), new Promise((late) => setTimeout(late, 3000))]);
    const menu = new Menu();
    for (const { id, name, about } of asking.models)
      menu.addItem((item) =>
        item
          .setTitle(about ? `${name} · ${about}` : name)
          .setChecked(id === asking.model)
          .onClick(() => asking.use(id)),
      );
    const { left, top } = button.getBoundingClientRect();
    menu.showAtPosition({ x: left, y: top }, button.ownerDocument);
  };
  return (
    <button
      type="button"
      className={cn(buttonClass.quiet, "h-7 gap-1 px-2 font-normal text-xs sm:h-7")}
      aria-label={`${name} answers. Change model`}
      aria-haspopup="menu"
      onClick={(event) => void choose(event.currentTarget)}
    >
      {name}
      <Icon name="chevron-down" className="[&>svg]:size-3" />
    </button>
  );
}
