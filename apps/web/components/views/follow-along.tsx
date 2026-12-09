"use client";

import { BookOpenTextIcon } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Follow-along ("Cooking mode", spec 01 `detail.follow_along`): a reading mode for working from the
 * page. Presentation only: larger steps that can be ticked off, larger checklist rows, and a screen
 * wake lock where the browser offers one. Nothing is saved.
 */
const FollowAlongContext = createContext<{ on: boolean; setOn: (on: boolean) => void; awake: boolean }>({
  on: false,
  setOn: () => {},
  awake: false,
});

export function useFollowAlong() {
  return useContext(FollowAlongContext);
}

interface WakeLockSentinelLike {
  release(): Promise<void>;
}
interface WakeLockLike {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

/** Holds the mode and marks its subtree (`data-follow="on"`, Tailwind `group/follow`). */
export function FollowAlongScope({ children, className }: { children: React.ReactNode; className?: string }) {
  const [on, setOn] = useState(false);
  const [awake, setAwake] = useState(false);

  // Keep the screen on while the mode is on (re-acquired when the tab becomes visible again: the
  // browser drops the lock when it is hidden). Unsupported or refused: the mode still works.
  useEffect(() => {
    if (!on) return;
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    if (!wakeLock) return;
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock
        .request("screen")
        .then((s) => {
          if (cancelled) void s.release();
          else {
            sentinel = s;
            setAwake(true);
          }
        })
        .catch(() => setAwake(false));
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => {});
      setAwake(false);
    };
  }, [on]);

  // Escape leaves the mode (unless a dialog or a field has the key).
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target;
      if (t instanceof Element && t.closest("input, textarea, select, [role=dialog]")) return;
      setOn(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);

  return (
    <FollowAlongContext.Provider value={{ on, setOn, awake }}>
      <div data-follow={on ? "on" : "off"} className={cn("group/follow", className)}>
        {children}
      </div>
    </FollowAlongContext.Provider>
  );
}

/** The toggle, labelled by the pack ("Cooking mode"). */
export function FollowAlongToggle({ label }: { label: string }) {
  const { on, setOn, awake } = useFollowAlong();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => setOn(!on)}
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-md border px-3 font-medium text-sm outline-none transition-[background-color,border-color,color] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 max-sm:h-10 [&_svg]:size-4",
          on
            ? "border-foreground/30 bg-foreground/8 text-foreground"
            : "border-input bg-card text-foreground shadow-(--shadow-control) hover:border-foreground/40",
        )}
      >
        <BookOpenTextIcon aria-hidden />
        {label}
        <span className={cn("text-xs", on ? "text-foreground" : "text-muted-foreground")}>
          {on ? "On" : "Off"}
        </span>
      </button>
      {on ? (
        <span role="status" className="text-muted-foreground text-xs max-sm:hidden">
          {awake ? "The screen stays on. Esc to leave." : "Esc to leave."}
        </span>
      ) : null}
    </span>
  );
}
