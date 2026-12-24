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
        className={`mt-1 whitespace-pre-wrap break-words rounded-md border border-border bg-card px-3 py-2 text-sm ${old ? "text-muted-foreground line-through" : ""}`}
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
      className="outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg border border-pending/35 bg-pending-surface px-4 py-3"
    >
      <p>
        <span className="font-medium">{item.from}</span> {named && !change ? "suggests deleting" : what}
        {named ? (
          <>
            {change ? " to " : " "}
            <button type="button" className="link" onClick={() => host.openPage(item.note, false)}>
              {titleOf(item.note)}
            </button>
          </>
        ) : null}
        <span className="text-muted-foreground text-sm"> · {day(item.made)}</span>
      </p>
      {item.why ? <p className="mt-1 text-sm">{item.why}</p> : null}
      {shown ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Lines label="Now" text={shown.before} old />
          <Lines label="Suggested" text={shown.after} />
        </div>
      ) : null}
      {refused ? (
        <p role="alert" className="mt-3 text-destructive text-sm">
          {refused}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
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
