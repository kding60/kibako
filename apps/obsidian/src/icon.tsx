import { addIcon, setIcon } from "obsidian";
import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** The box from the wordmark, for tabs and the ribbon. */
export const KIBAKO_ICON = "kibako-box";

export function addKibakoIcon(): void {
  addIcon(
    KIBAKO_ICON,
    '<g transform="scale(4.5454)" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="2.75" y="5.75" width="16.5" height="12.5" rx="1.75"/><path d="M6.5 10.25h9M6.5 13.75h5.5"/><path d="M8.5 5.75V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.75"/></g>',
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
