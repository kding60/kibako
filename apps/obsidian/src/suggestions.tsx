// Changes assistants want to make to what is already there, each to approve or reject.

import { changeInWords } from "@core/vault";
import { buttonClass } from "@core/views";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { WaitingSuggestion } from "./store.ts";
import type { Host } from "./ui.tsx";

const day = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
export const titleOf = (path: string) => (path.split("/").at(-1) ?? path).replace(/\.md$/, "");

function Lines({ label, text, old }: { label: string; text: string; old?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p
        className={`mt-0.5 whitespace-pre-wrap break-words ${old ? "text-muted-foreground line-through" : "font-medium"}`}
      >
        {text.trim() === "" ? "(nothing)" : text}
      </p>
    </div>
  );
}

function Item({
  host,
  item,
  named,
  onDecide,
}: {
  host: Host;
  item: WaitingSuggestion;
  named: boolean;
  onDecide: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const { change } = item;
  const decide = async (approve: boolean) => {
    setBusy(true);
    setRefused(null);
    onDecide();
    try {
      if (approve) {
        const result = await host.store.approve(item);
        if (!result.ok) setRefused(result.message);
      } else await host.store.reject(item);
    } catch {
      setRefused("That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const shown = change && changeInWords(change, host.store.typeAt(item.note)?.fields);
  const what = change ? "suggests a change" : "suggests deleting this note";
  return (
    <li
      tabIndex={-1}
      className="overflow-hidden rounded-lg border border-pending/35 bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* Amber only where it says that this waits; what it is about reads like any other card. */}
      <p className="bg-pending-surface px-4 py-2.5 text-pending-foreground">
        <span className="font-semibold">{item.from}</span> {named && !change ? "suggests deleting" : what}
        {named ? (
          <>
            {change ? " to " : " "}
            <button type="button" className="link" onClick={() => host.openPage(item.note, false)}>
              {titleOf(item.note)}
            </button>
          </>
        ) : null}
        <span className="text-sm"> · {day(item.made)}</span>
      </p>
      <div className="flex flex-col gap-3 px-4 pt-3 pb-4">
        {item.why ? <p>{item.why}</p> : null}
        {shown ? (
          <div className="grid gap-x-8 gap-y-3 border-rule border-t pt-3 first:border-t-0 first:pt-0 sm:grid-cols-2">
            <Lines label="Now" text={shown.before} old />
            <Lines label="Suggested" text={shown.after} />
          </div>
        ) : null}
        {refused ? (
          <p role="alert" className="text-destructive text-sm">
            {refused}
          </p>
        ) : null}
        <div className="mt-1 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide(true)}
            className={buttonClass.primary}
          >
            {change ? "Approve" : "Delete note"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide(false)}
            className={buttonClass.outline}
          >
            Reject
          </button>
        </div>
      </div>
    </li>
  );
}

export function Suggestions({
  host,
  items,
  named = false,
  className = "",
  empty = null,
}: {
  host: Host;
  items: WaitingSuggestion[];
  /** Say which note each one is about (off on the note's own page). */
  named?: boolean;
  className?: string;
  /** Shown when nothing waits. */
  empty?: ReactNode;
}) {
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
    const rows = el.querySelectorAll<HTMLElement>(":scope > ul > li");
    (rows[Math.min(at, rows.length - 1)] ?? el).focus();
  }, [items]);
  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      {items.length === 0 ? (
        empty
      ) : (
        <ul aria-label="Suggested changes" className={`space-y-4 ${className}`}>
          {items.map((item, at) => (
            <Item
              key={item.file}
              host={host}
              item={item}
              named={named}
              onDecide={() => {
                decided.current = { file: item.file, at };
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
