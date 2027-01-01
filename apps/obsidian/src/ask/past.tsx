// The chats to go back to, in the place of the chat while the person looks for one.
import { buttonClass } from "@core/views";
import { cn } from "cn";
import { useEffect, useRef } from "react";
import { Icon } from "../icon.tsx";
import { type Kept, titleOf, topicOf, whenOf } from "./history.ts";

export function Past({
  chats,
  now,
  isAnswering,
  covered,
  open,
  remove,
  settings,
  close,
}: {
  chats: readonly Kept[];
  /** The one that is open. */
  now: string;
  /** Also one about another page than what is open. */
  isAnswering: (id: string) => boolean;
  /** How much of the bottom is under something else. */
  covered: number;
  open: (id: string) => void;
  remove: (id: string) => void;
  /** To have chats kept; null when they are. */
  settings: (() => void) | null;
  close: () => void;
}) {
  const header = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLOListElement>(null);
  /** Where the keyboard goes when the one it was on is deleted. */
  const next = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: also after one of them is gone
  useEffect(() => {
    const rows = list.current?.children;
    const row = rows?.[Math.min(next.current, rows.length - 1)];
    (row?.querySelector("button") ?? header.current)?.focus();
  }, [chats.length]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the buttons in it have the keyboard
    <div
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <div className="kibako-ask-paper kibako-ask-top sticky top-0 z-10 -mx-4 flex h-11 items-center justify-between gap-3 pr-2.5 pl-4">
        <h2 className="font-semibold text-sm">Chats</h2>
        <button
          ref={header}
          type="button"
          className={cn(buttonClass.quiet, "size-8 px-0 sm:h-8 [&_svg]:size-4")}
          aria-label="Back to the chat"
          onClick={close}
        >
          <Icon name="x" />
        </button>
      </div>
      {settings ? (
        <p className="pt-2 text-muted-foreground text-sm">
          Chats are not being kept.{" "}
          <button type="button" className="link" onClick={settings}>
            Open settings
          </button>
        </p>
      ) : chats.length === 0 ? (
        <p className="pt-2 text-muted-foreground text-sm">
          No chats yet. The ones you have from now on are kept here, on this computer only.
        </p>
      ) : null}
      <ol
        ref={list}
        aria-label="Chats"
        className="-mx-2 m-0 list-none p-0 pt-2"
        style={{ paddingBottom: covered + 12 }}
      >
        {chats.map((chat, at) => {
          const title = titleOf(chat);
          const topic = topicOf(chat);
          const isNow = chat.id === now;
          const when = isAnswering(chat.id) ? "Answering now" : isNow ? "Open now" : whenOf(chat.changed);
          // What is under the header or the status bar is not in sight.
          const inSight = { scrollMarginTop: "3.5rem", scrollMarginBottom: covered + 12 };
          return (
            <li
              key={chat.id}
              className="kibako-ask-past flex items-start gap-1 rounded-lg pr-1 hover:bg-foreground/6 has-[:focus-visible]:bg-foreground/6"
            >
              <button
                type="button"
                aria-current={isNow || undefined}
                style={inSight}
                className="min-w-0 grow rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => open(chat.id)}
              >
                <span className="line-clamp-2 break-words text-foreground text-sm leading-snug">{title}</span>
                <span className="mt-0.5 block truncate text-muted-foreground text-xs">
                  {when}
                  {topic === "" ? null : `, about ${topic}`}
                </span>
              </button>
              <button
                type="button"
                className={cn(buttonClass.quiet, "mt-1.5 size-7 shrink-0 px-0 sm:h-7 [&_svg]:size-3.5")}
                style={inSight}
                aria-label={`Delete “${title}”`}
                onClick={() => {
                  next.current = at;
                  remove(chat.id);
                }}
              >
                <Icon name="trash-2" />
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
