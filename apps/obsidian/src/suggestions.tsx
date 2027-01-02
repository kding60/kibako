// Changes assistants want to make to what is already there, each to approve or reject.

import { changeInWords } from "@core/vault";
import { buttonClass, LineChange } from "@core/views";
import { cn } from "cn";
import { Keymap } from "obsidian";
import { useEffect, useRef, useState } from "react";
import type { WaitingSuggestion } from "./store.ts";
import type { Host } from "./ui.tsx";

export const day = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
/** Of those in a list, until the person asks for the rest. */
export const WAITING_SHOWN = 3;
export const waitingTitle = (count: number) =>
  `${count} ${count === 1 ? "change is" : "changes are"} waiting for your review`;
export const titleOf = (path: string) => (path.split("/").at(-1) ?? path).replace(/\.md$/, "");

/** `quiet`: what is struck through and what is not says which is which. */
function Lines({ label, text, old, quiet }: { label: string; text: string; old?: boolean; quiet?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={quiet ? "sr-only" : "text-muted-foreground text-xs"}>{label}</p>
      <p
        className={`mt-0.5 whitespace-pre-wrap break-words ${old ? "text-muted-foreground line-through" : "font-medium"}`}
      >
        {text.trim() === "" ? "(nothing)" : text}
      </p>
    </div>
  );
}

const isLong = (text: string) => text.includes("\n");

/** What is different: of one line both versions, of several only the lines that are. */
export function Changed({
  item: { change, language },
  fields,
  was = "Now",
  quiet = false,
  className,
}: {
  item: WaitingSuggestion;
  fields: Parameters<typeof changeInWords>[1];
  /** What the lines before are called. */
  was?: string;
  /** In a narrow place, without saying which is which. */
  quiet?: boolean;
  className?: string;
}) {
  if (!change) return null;
  if (language !== undefined)
    return (
      <LineChange
        before={change.before}
        after={change.after}
        language={language}
        brief
        className={className}
      />
    );
  const { before, after } = changeInWords(change, fields);
  if (isLong(before) || isLong(after))
    return <LineChange before={before} after={after} brief className={className} />;
  return (
    <div className={cn(quiet ? "space-y-0.5 text-sm" : "grid gap-x-8 gap-y-3 sm:grid-cols-2", className)}>
      <Lines label={was} text={before} old quiet={quiet} />
      <Lines label="Suggested" text={after} quiet={quiet} />
    </div>
  );
}

/** Approving or rejecting one, and why that could not be done. */
export function useDecision(
  host: Host,
  item: WaitingSuggestion,
  onDecided?: (item: WaitingSuggestion, approved: boolean) => void,
) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const decide = async (approve: boolean) => {
    setBusy(true);
    setRefused(null);
    try {
      if (approve) {
        const result = await host.store.approve(item);
        if (!result.ok) return setRefused(result.message);
      } else await host.store.reject(item);
      onDecided?.(item, approve);
    } catch {
      setRefused("That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, refused, decide };
}

function Item({
  host,
  item,
  named,
  brief,
  onDecide,
  onDecided,
}: {
  host: Host;
  item: WaitingSuggestion;
  named: boolean;
  brief: boolean;
  onDecide: () => void;
  onDecided?: (item: WaitingSuggestion, approved: boolean) => void;
}) {
  const { busy, refused, decide: start } = useDecision(host, item, onDecided);
  const { change } = item;
  const decide = (approve: boolean) => {
    onDecide();
    return start(approve);
  };
  const what = change ? "suggests a change" : "suggests deleting this note";
  const note = (
    <button type="button" className="link" onClick={() => host.openPage(item.note, false)}>
      {titleOf(item.note)}
    </button>
  );
  const small = brief ? "h-8 px-2.5 text-[0.8125rem] sm:h-7" : "";
  return (
    <li
      tabIndex={-1}
      className="overflow-hidden rounded-lg border border-pending/35 bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* Amber only where it says that this waits; what it is about reads like any other card. */}
      {brief ? (
        <p className="flex items-baseline gap-2 px-3.5 pt-3 font-medium text-pending-foreground text-sm">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-pending" />
          <span className="min-w-0">
            {change ? "Change " : "Delete "}
            {note}?
          </span>
        </p>
      ) : (
        <p className="bg-pending-surface px-4 py-2.5 text-pending-foreground">
          <span className="font-semibold">{item.from}</span> {named && !change ? "suggests deleting" : what}
          {named ? (
            <>
              {change ? " to " : " "}
              {note}
            </>
          ) : null}{" "}
          <span className="whitespace-nowrap text-sm">· {day(item.made)}</span>
        </p>
      )}
      <div className={`flex flex-col ${brief ? "gap-2 px-3.5 pt-2 pb-3.5" : "gap-3 px-4 pt-3 pb-4"}`}>
        {item.why && !brief ? <p>{item.why}</p> : null}
        {change ? (
          <Changed
            item={item}
            fields={host.store.typeAt(item.note)?.fields}
            quiet={brief}
            className={brief ? "text-sm" : "border-rule border-t pt-3 first:border-t-0 first:pt-0"}
          />
        ) : null}
        {refused ? (
          <p role="alert" className="text-destructive text-sm">
            {refused}
          </p>
        ) : null}
        <div className="mt-1 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide(true)}
            className={cn(buttonClass.primary, small)}
          >
            {change ? "Approve" : "Delete note"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide(false)}
            className={cn(buttonClass.outline, small)}
          >
            Reject
          </button>
          {change ? (
            <button
              type="button"
              onClick={(event) => host.openChange(item, Keymap.isModEvent(event.nativeEvent))}
              className={cn("link ml-1.5", small ? "text-[0.8125rem]" : "text-sm")}
            >
              See in note
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function Suggestions({
  host,
  items,
  title,
  named = title !== undefined,
  brief = false,
  className = "",
  onNone,
  onDecided,
}: {
  host: Host;
  items: WaitingSuggestion[];
  /** Above those about several notes: each says which one, and only the first are shown to begin with. */
  title?: string;
  /** Each says which note it is about. */
  named?: boolean;
  /** Right under the words that say who suggests it, when and why. */
  brief?: boolean;
  className?: string;
  /** Where the keyboard goes after the last one is decided, when there is a better place than here. */
  onNone?: () => void;
  /** It was approved and done, or rejected. */
  onDecided?: (item: WaitingSuggestion, approved: boolean) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = title === undefined || all ? items : items.slice(0, WAITING_SHOWN);
  const box = useRef<HTMLDivElement>(null);
  const decided = useRef<{ file: string; at: number } | null>(null);
  // The suggestion that had the keyboard is gone once decided: the next one takes it, or what is left.
  useEffect(() => {
    const el = box.current;
    if (!el || !decided.current || items.some((i) => i.file === decided.current?.file)) return;
    const { at } = decided.current;
    decided.current = null;
    const { activeElement, body } = el.ownerDocument;
    if (activeElement && activeElement !== body) return;
    const rows = el.querySelectorAll<HTMLElement>(":scope > div > ul > li");
    const next = rows[Math.min(at, rows.length - 1)];
    if (next) next.focus();
    else if (onNone) onNone();
    else el.focus();
  }, [items, onNone]);
  // "Show all" is gone once pressed: the first one it brought takes the keyboard.
  useEffect(() => {
    if (all) box.current?.querySelectorAll<HTMLElement>(":scope > div > ul > li")[WAITING_SHOWN]?.focus();
  }, [all]);
  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      {items.length === 0 ? null : (
        <div className={className}>
          {title === undefined ? null : <h2 className="t-section mb-3">{title}</h2>}
          <ul aria-label="Suggested changes" className="space-y-4">
            {shown.map((item, at) => (
              <Item
                key={item.file}
                host={host}
                item={item}
                named={named}
                brief={brief}
                onDecided={onDecided}
                onDecide={() => {
                  decided.current = { file: item.file, at };
                }}
              />
            ))}
          </ul>
          {shown.length < items.length ? (
            <button type="button" className="link mt-3 text-sm" onClick={() => setAll(true)}>
              Show all {items.length}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
