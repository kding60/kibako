import { cn } from "cn";
import { BookOpenTextIcon } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";

/**
 * Follow-along ("Cooking mode"): a reading mode for working from the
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

  const scope = useRef<HTMLDivElement>(null);

  // Keep the screen on while the mode is on and the page is in sight: not behind another tab, in the
  // browser or in Obsidian. Unsupported or refused: the mode still works.
  useEffect(() => {
    const el = scope.current;
    const view = el?.ownerDocument.defaultView;
    const wakeLock = (view?.navigator as (Navigator & { wakeLock?: WakeLockLike }) | undefined)?.wakeLock;
    if (!on || !el || !view || !wakeLock) return;
    const page = el.ownerDocument;
    let inSight = true;
    let held: Promise<WakeLockSentinelLike | null> | null = null;
    const letGo = () => {
      void held?.then((lock) => lock?.release()).catch(() => {});
      held = null;
      setAwake(false);
    };
    const update = () => {
      const wanted = inSight && page.visibilityState === "visible";
      if (!wanted) letGo();
      else if (!held) {
        const asked = wakeLock.request("screen").catch(() => null);
        held = asked;
        void asked.then((lock) => {
          if (held === asked) setAwake(lock !== null);
        });
      }
    };
    const watcher = new view.IntersectionObserver((entries) => {
      inSight = entries.at(-1)?.isIntersecting ?? true;
      update();
    });
    watcher.observe(el);
    page.addEventListener("visibilitychange", update);
    update();
    return () => {
      watcher.disconnect();
      page.removeEventListener("visibilitychange", update);
      letGo();
    };
  }, [on]);

  // Escape leaves the mode, unless a dialog, a field or something beside this page has the key.
  useEffect(() => {
    const el = scope.current;
    const page = el?.ownerDocument;
    if (!on || !el || !page) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const at = e.target as Element | null;
      if (!at || !(el.contains(at) || at.contains(el))) return;
      if (at.closest?.("input:not([type=checkbox]), textarea, select, [role=dialog]")) return;
      setOn(false);
    };
    page.addEventListener("keydown", onKey);
    return () => page.removeEventListener("keydown", onKey);
  }, [on]);

  return (
    <FollowAlongContext.Provider value={{ on, setOn, awake }}>
      <div ref={scope} data-follow={on ? "on" : "off"} className={cn("group/follow", className)}>
        {children}
      </div>
    </FollowAlongContext.Provider>
  );
}

/** The toggle, labelled by the type ("Cooking mode"). */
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
