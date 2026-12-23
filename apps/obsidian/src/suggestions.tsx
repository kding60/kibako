// Changes assistants want to make to what is already there, each to approve or reject.
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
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

function Item({ host, item, named }: { host: Host; item: WaitingSuggestion; named: boolean }) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const { change } = item;
  const decide = async (approve: boolean) => {
    setBusy(true);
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
  const what = change ? "suggests a change" : "suggests deleting this note";
  return (
    <li className="rounded-lg border border-pending/35 bg-pending-surface px-4 py-3">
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
        <span className="text-muted-foreground text-sm"> {day(item.made)}</span>
      </p>
      {item.why ? <p className="mt-1 text-sm">{item.why}</p> : null}
      {change ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Lines label="Now" text={change.before} old />
          <Lines label="Suggested" text={change.after} />
        </div>
      ) : null}
      {refused ? <p className="mt-3 text-destructive text-sm">{refused}</p> : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide(true)}
          className={buttonVariants({ size: "sm" })}
        >
          {change ? "Approve" : "Delete note"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide(false)}
          className={buttonVariants({ variant: "outline", size: "sm" })}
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
}: {
  host: Host;
  items: WaitingSuggestion[];
  /** Say which note each one is about (off on the note's own page). */
  named?: boolean;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul aria-label="Suggested changes" className={`space-y-4 ${className}`}>
      {items.map((item) => (
        <Item key={item.file} host={host} item={item} named={named} />
      ))}
    </ul>
  );
}
