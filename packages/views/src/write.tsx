// Writing in a note's page: a section turns into an editor of its own words where it stands, and back.
import { type DetailBlock, isOwnPlace } from "@core/vault/view";
import { cn } from "cn";
import {
  createContext,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { buttonClass } from "./chrome/button.ts";
import { useFollowAlong } from "./follow-along.tsx";
import { ViewHostContext } from "./host.ts";
import type { PatchResult } from "./types.ts";
import { lettersBefore, placeIn } from "./utils/caret.ts";
import { type LogOrder, logOrder } from "./utils/log-order.ts";
import { placeInTables } from "./utils/table.ts";

/** Words of the note, by the field that shows them. */
interface Written {
  field: string;
  words: string;
}

/** What was written, to change it again; `now`: what somebody else made of it meanwhile. */
export type WriteResult = ({ ok: true } & Written) | { ok: false; message: string; now?: Written };

/** How the page is written in. */
export interface PageWriting {
  /** The note's own words, with their markup, by the field that shows them. */
  source: Readonly<Record<string, string>>;
  /** `was`: what they replace. */
  save: (field: string, was: string, words: string) => Promise<WriteResult>;
  rename: (title: string) => Promise<PatchResult>;
  /** Puts a picture with the person's others; the link to it. */
  attach: (file: File) => Promise<{ ok: true; link: string } | { ok: false; message: string }>;
  /** While a section is written in, the page around it stays as it is. */
  hold: (writing: boolean) => void;
  /** Whether somebody else changed the note since, which the page doesn't show while it is held. */
  hasChanged?: () => boolean;
  /** Gives the person their words back when the page went before they could be saved. */
  lost: (label: string, words: string) => void;
}

interface Open {
  /** Which time of writing this is. */
  key: number;
  field: string;
  at: number | null;
}

interface Writing extends PageWriting {
  open: Open | null;
  start: (field: string, at: number | null) => void;
  stop: (key: number) => void;
  /** Set by the open section: saves it and closes it, or says that it has to stay. */
  leaving: RefObject<(() => Promise<boolean>) | null>;
}

export const WritingContext = createContext<Writing | null>(null);

export function useWriting(page: PageWriting | undefined): Writing | null {
  const [open, setOpen] = useState<(Open & { words: string }) | null>(null);
  const now = useRef<Open>(null);
  const started = useRef(0);
  const leaving = useRef<() => Promise<boolean>>(null);
  const { Editor } = useContext(ViewHostContext);
  if (!page || !Editor) return null;
  const go = (to: (Open & { words: string }) | null) => {
    now.current = to;
    page.hold(to !== null);
    setOpen(to);
  };
  const { source } = page;
  // A heading written in the section before changes what the ones after it are called.
  const moved =
    open && open.words !== "" && source[open.field] !== open.words
      ? Object.keys(source).find((field) => source[field] === open.words)
      : undefined;
  return {
    ...page,
    open: open && moved ? { ...open, field: moved } : open,
    leaving,
    start: (field, at) => {
      started.current += 1;
      const to = { key: started.current, field, at, words: source[field] ?? "" };
      if (!leaving.current) return go(to);
      // Words that can't be saved are not left behind.
      void leaving.current().then((left) => {
        if (left && started.current === to.key) go(to);
      });
    },
    stop: (key) => {
      if (now.current?.key === key) go(null);
    },
  };
}

const orderOf = (block: DetailBlock, source: string): LogOrder | null =>
  block.type === "timeline" ? logOrder(source) : null;

/** What each new line of a list starts with; undefined where words are only words. */
export function itemStart(block: DetailBlock, today: string): string | undefined {
  switch (block.type) {
    case "checklist":
      return block.checked_key ? "- [ ] " : "- ";
    case "numbered_steps":
      return "1. ";
    case "list":
      return "- ";
    case "timeline":
      return `- ${today}: `;
    default:
      return undefined;
  }
}

/** How a list looks while it is written in: like the block it stands for. */
const lookOf = (block: DetailBlock): string =>
  block.type === "list" && block.style === "quote" ? "quote" : block.type;

const REST =
  "a, button, input, select, textarea, label, summary, audio, video, iframe, [role=slider], .internal-embed, .callout.is-collapsible > .callout-title";

/** A section as it is read. A press on its words starts writing there. */
export function Writable({
  block,
  field,
  label,
  children,
}: {
  block: DetailBlock;
  field: string;
  label: string;
  children: ReactNode;
}) {
  const writing = useContext(WritingContext);
  const { on } = useFollowAlong();
  if (!writing || on) return children;
  const source = writing.source[field] ?? "";
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const pressed = event.target as Element;
    if (event.defaultPrevented || pressed.closest(REST)) return;
    // Words were chosen, to copy them.
    const chosen = pressed.ownerDocument.getSelection();
    if (chosen && !chosen.isCollapsed) return;
    const cell = placeInTables(event.currentTarget, source, event);
    if (cell !== null && !orderOf(block, source)) return writing.start(field, cell);
    const spot = lettersBefore(event.currentTarget, event.clientX, event.clientY);
    const order = orderOf(block, source);
    if (spot && order && spot.item !== null) spot.item = order.placeOf(spot.item);
    writing.start(field, spot && placeIn(order?.words ?? source, spot));
  };
  return (
    // The button is the keyboard's way in.
    // biome-ignore lint/a11y/noStaticElementInteractions: see above
    // biome-ignore lint/a11y/useKeyWithClickEvents: see above
    <div className="group/write relative min-w-0 cursor-text" onClick={onClick}>
      <button
        type="button"
        data-write={field}
        className={cn(
          buttonClass.outline,
          // Its -1px margin would keep the browser from filling a second column.
          "sr-only m-0 focus-visible:not-sr-only focus-visible:absolute focus-visible:-top-2 focus-visible:right-0 focus-visible:z-20 focus-visible:h-8 focus-visible:px-3",
        )}
        onClick={() => writing.start(field, null)}
      >
        Edit {label}
      </button>
      {children}
    </div>
  );
}

const IDLE = 1500;

/** The editor of one section. It saves while the person pauses and when they leave. */
export function SectionEditor({
  block,
  field,
  label,
  level,
  today,
}: {
  block: DetailBlock;
  field: string;
  label: string;
  level?: 2 | 3;
  today: string;
}) {
  const writing = useContext(WritingContext) as Writing;
  const { Editor, notify } = useContext(ViewHostContext);
  const item = itemStart(block, today);
  const [mine] = useState(writing.open);
  const [source] = useState(() => writing.source[field] ?? "");
  const [order] = useState(() => orderOf(block, source));
  // A list nobody has written in yet starts with its first item, a heading of one's own with its mark.
  const [first] = useState(() =>
    item && /^(?:##[ \t].*\n)?(?:\s*(?:[-*+]|\d+[.)])(?:\s+\[.\])?\s*)*$/.test(source)
      ? `${/^##.*\n/.exec(source)?.[0] ?? ""}${item}`
      : source === "" && isOwnPlace(field)
        ? "## "
        : (order?.words ?? source),
  );
  const [trouble, setTrouble] = useState<{ message: string; now?: Written } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const focus = useRef<() => void>(null);
  const state = useRef({ at: { field, words: source }, words: first, saved: first, gone: false });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** While a press goes on: it may be on what should open next, which must not move from under it. */
  const pressing = useRef<Promise<void>>(undefined);
  const save = useRef<(leaving: boolean) => Promise<WriteResult>>(null);
  save.current = (leaving) => {
    clearTimeout(timer.current);
    const next = queue.current.then(async (): Promise<WriteResult> => {
      const now = state.current;
      const { at, words } = now;
      // Everything taken out may be on its way to other words; what was there goes when the person does.
      if (words === now.saved || (!leaving && words.trim() === "")) return { ok: true, ...at };
      const written = words === first ? source : (order?.back(words) ?? words);
      const result = await writing.save(at.field, at.words, written);
      if (result.ok) {
        now.at = { field: result.field, words: result.words };
        now.saved = words;
      }
      return result;
    });
    queue.current = next;
    return next;
  };
  const pause = async () => {
    const result = await save.current?.(false);
    // Words that can't be read yet may only not be finished.
    if (result && !result.ok && result.now && !state.current.gone) setTrouble(result);
  };
  const leave = async (): Promise<boolean> => {
    await pressing.current;
    const result = await save.current?.(true);
    if (state.current.gone || !result) return false;
    if (result.ok) writing.stop(mine?.key ?? 0);
    else setTrouble(result);
    return result.ok;
  };
  const latest = useRef({ leave, pause, writing });
  latest.current = { leave, pause, writing };
  useEffect(() => {
    const now = state.current;
    now.gone = false;
    const view = box.current?.ownerDocument;
    const { leaving } = latest.current.writing;
    const left = () => latest.current.leave();
    leaving.current = left;
    // A phone may close the app while it is out of sight.
    const onHide = () => {
      if (view?.visibilityState === "hidden") void latest.current.pause();
    };
    const onPress = () => {
      pressing.current = new Promise((resolve) => {
        // The click comes right after.
        const up = () => setTimeout(resolve);
        view?.addEventListener("pointerup", up, { once: true });
        view?.addEventListener("pointercancel", up, { once: true });
      });
    };
    view?.addEventListener("visibilitychange", onHide);
    view?.addEventListener("pointerdown", onPress, true);
    return () => {
      view?.removeEventListener("visibilitychange", onHide);
      view?.removeEventListener("pointerdown", onPress, true);
      clearTimeout(timer.current);
      now.gone = true;
      if (leaving.current === left) leaving.current = null;
      if (now.words === now.saved) return;
      const { lost } = latest.current.writing;
      void save.current?.(true).then((result) => result.ok || lost(label, now.words));
    };
  }, [label]);
  const [isBeside, setBeside] = useState(false);
  useEffect(() => {
    if (!isBeside) return;
    // They look at the page for what they asked for there. Only once it is known which changes are their own.
    void queue.current.then(() => {
      if (!state.current.gone && latest.current.writing.hasChanged?.()) void latest.current.leave();
    });
  });
  useEffect(() => {
    // Who left with the keyboard, or pressed where nothing is, answers here.
    const view = box.current?.ownerDocument;
    if (trouble && view?.activeElement === view?.body) alert.current?.querySelector("button")?.focus();
  }, [trouble]);
  if (!Editor) return null;
  return (
    <div ref={box} data-writing={field} data-level={level} className="min-w-0">
      <Editor
        value={first}
        at={first === (order?.words ?? source) ? (mine?.at ?? null) : null}
        item={item}
        look={lookOf(block)}
        label={label}
        focus={focus}
        attach={async (file) => {
          const result = await writing.attach(file);
          if (!result.ok) notify(result.message);
          else if (state.current.gone)
            notify(
              `The picture is in your vault as ${result.link}, but you had left before it could be put here.`,
            );
          return result;
        }}
        onChange={(words) => {
          state.current.words = words;
          setTrouble((now) => (now?.now ? now : null));
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void latest.current.pause(), IDLE);
        }}
        onLeave={() => void latest.current.leave()}
        onBeside={(is) => {
          setBeside(is);
          if (is) void latest.current.pause();
        }}
      />
      {trouble ? (
        <div ref={alert} role="alert" className="mt-3 border-pending border-l-2 pl-3 text-sm">
          <p className="text-pending-foreground">{trouble.message}</p>
          {trouble.now ? (
            <div className="mt-2">
              <p className="text-muted-foreground">
                {trouble.now.words === "" ? "It was taken out of the note." : "It now says:"}
              </p>
              {trouble.now.words === "" ? null : (
                <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words">
                  {trouble.now.words}
                </p>
              )}
            </div>
          ) : null}
          <p className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass.outline}
              onClick={() => {
                setTrouble(null);
                if (!trouble.now) return focus.current?.();
                state.current.at = trouble.now;
                void leave();
              }}
            >
              {trouble.now ? "Keep what I wrote" : "Go on writing"}
            </button>
            <button
              type="button"
              className={buttonClass.outline}
              onClick={() => {
                state.current.words = state.current.saved;
                writing.stop(mine?.key ?? 0);
              }}
            >
              {trouble.now ? "Keep the other" : "Discard what I wrote"}
            </button>
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** The focus has nowhere to be when an editor closes: back to the way in, or without the keyboard to the page. */
export function useFocusAfter(writing: Writing | null, page: RefObject<HTMLElement | null>): void {
  const was = useRef<string | null>(null);
  const open = writing?.open?.field ?? null;
  useLayoutEffect(() => {
    const left = was.current;
    was.current = open;
    const el = page.current;
    if (left === null || open !== null || !el || el.ownerDocument.activeElement !== el.ownerDocument.body)
      return;
    const way = [...el.querySelectorAll<HTMLElement>("[data-write]")].find((b) => b.dataset.write === left);
    (way ?? el).focus({ preventScroll: true });
  }, [open, page]);
}
