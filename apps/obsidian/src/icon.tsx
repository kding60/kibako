import { cn } from "cn";
import { addIcon, setIcon } from "obsidian";
import { useLayoutEffect, useRef } from "react";

/** A wooden box from above, four boards joined around what is kept: docs/images/logo.svg in one line. */
export const KIBAKO_ICON = "kibako-box";

export function addKibakoIcon(): void {
  addIcon(
    KIBAKO_ICON,
    // Drawn on a grid of 24 with Obsidian's own weight of line, so it sits level with the icons beside it.
    '<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M8 8h8v8H8zM16 3v5M21 16h-5M8 21v-5M3 8h5"/></g>',
  );
}

/** Any icon Obsidian knows by name, so a type file can use all of them. */
export function Icon({ name, className }: { name: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setIcon(el, name);
    if (el.childElementCount === 0) setIcon(el, "file-text");
  }, [name]);
  return <span ref={ref} aria-hidden className={cn("inline-flex shrink-0 [&>svg]:size-4", className)} />;
}
