"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

// The Inbox review desk's client side: keyboard shortcuts and where focus lands after a move.
// Selection itself is the `?item=` search param, so every move is a plain link and works without JS.

/** Set before moving to another item, so its heading takes focus when it renders. */
let focusOnArrival = false;

export function arriveFocused() {
  focusOnArrival = true;
}

/** The selected change's heading; focused after a keyboard move or a decision (not on first load). */
export function ReviewHeading({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusOnArrival) return;
    focusOnArrival = false;
    ref.current?.focus();
  }, []);
  return (
    <h2 ref={ref} id="review-title" tabIndex={-1} className={className}>
      {children}
    </h2>
  );
}

/** A queue link that hands focus to the change it opens. */
export function QueueLink({ onClick, ...props }: React.ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        arriveFocused();
        onClick?.(e);
      }}
    />
  );
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const el = target;
  return (
    el.isContentEditable ||
    el.closest(
      "input, textarea, select, [contenteditable=true], [role=dialog], [role=listbox], [role=menu]",
    ) !== null
  );
}

/**
 * j / k: next / previous change. a: approve. e: edit & approve. r: reject. Never while typing in a
 * field or with a dialog open, and never with a modifier key (browser and screen-reader shortcuts
 * keep working). The same actions are buttons and links on the page.
 */
export function InboxKeys({
  prevHref,
  nextHref,
  ids,
  currentId,
}: {
  prevHref: string | null;
  nextHref: string | null;
  ids: readonly string[];
  currentId: string;
}) {
  const router = useRouter();

  // Older links (and the chat card) point at /suggestions#<id>: select that change.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (hash && hash !== currentId && ids.includes(hash)) {
      router.replace(`/suggestions?item=${encodeURIComponent(hash)}`);
    }
  }, [ids, currentId, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.repeat || typing(e.target)) return;
      const click = (action: string) => {
        const button = document.querySelector<HTMLButtonElement>(`[data-inbox-action="${action}"]`);
        if (!button || button.getAttribute("aria-disabled") === "true") return;
        e.preventDefault();
        button.click();
      };
      switch (e.key) {
        case "j":
          if (nextHref) {
            e.preventDefault();
            arriveFocused();
            router.push(nextHref);
          }
          break;
        case "k":
          if (prevHref) {
            e.preventDefault();
            arriveFocused();
            router.push(prevHref);
          }
          break;
        case "a":
          click("approve");
          break;
        case "e":
          click("edit");
          break;
        case "r":
          click("reject");
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nextHref, prevHref, router]);

  return null;
}
