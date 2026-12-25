import { cn } from "cn";
import { type RefObject, useEffect, useRef, useState } from "react";

/** What scrolls the page: its pane, or without one the window's own scroller. */
function scrollerOf(el: Element): Element | null {
  const style = el.ownerDocument.defaultView?.getComputedStyle.bind(el.ownerDocument.defaultView);
  for (let up = el.parentElement; up; up = up.parentElement)
    if (/auto|scroll/.test(style?.(up).overflowY ?? "")) return up;
  return el.ownerDocument.scrollingElement;
}

/**
 * The headings of a long page, kept in view beside it: a press goes to one, and the one being read is
 * marked. `sections` holds the page's sections in the same order, one element each, after any introduction.
 */
export function Outline({
  titles,
  sections,
}: {
  titles: readonly string[];
  sections: RefObject<HTMLElement | null>;
}) {
  const [at, setAt] = useState(0);
  /** The heading last pressed, and how far that scrolled: near the end the page can't bring it to the top. */
  const pressed = useRef<{ i: number; top: number } | null>(null);
  const count = titles.length;
  // Read when needed: the note can change while it is open.
  const all = () => (count > 0 ? [...(sections.current?.children ?? [])].slice(-count) : []);

  const mark = () => {
    const scroller = sections.current && scrollerOf(sections.current);
    if (!scroller) return;
    if (pressed.current?.top === scroller.scrollTop) return setAt(pressed.current.i);
    pressed.current = null;
    const { scrollTop, clientHeight, scrollHeight } = scroller;
    if (scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1) return setAt(count - 1);
    // What is being read is in the upper part of the pane.
    const line = (scroller.parentElement ? scroller.getBoundingClientRect().top : 0) + clientHeight * 0.3;
    const next = all().findIndex((el) => el.getBoundingClientRect().top > line);
    setAt(next === -1 ? count - 1 : Math.max(0, next - 1));
  };
  // After every drawing: the note may have changed, or the page stand somewhere else.
  useEffect(() => {
    mark();
    const scroller = sections.current && scrollerOf(sections.current);
    if (!scroller) return;
    // The window's own scroller tells its document.
    const on = scroller.parentElement ? scroller : scroller.ownerDocument;
    on.addEventListener("scroll", mark, { passive: true });
    return () => on.removeEventListener("scroll", mark);
  });

  const go = (i: number) => {
    const heading = all()[i]?.querySelector("h2");
    if (!heading || !sections.current) return;
    heading.scrollIntoView({ block: "start" });
    pressed.current = { i, top: scrollerOf(sections.current)?.scrollTop ?? 0 };
    setAt(i);
    // The keyboard goes on from there.
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  };
  return (
    <nav
      aria-label="On this page"
      className="sticky top-6 max-h-[calc(100dvh-6rem)] overflow-y-auto max-lg:hidden"
    >
      <h2 className="mb-2 font-semibold text-sm">On this page</h2>
      <ul>
        {titles.map((title, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two sections can have the same heading
          <li key={i}>
            <button
              type="button"
              aria-current={i === at ? "location" : undefined}
              onClick={() => go(i)}
              className={cn(
                "w-full rounded-sm py-1 text-left text-sm leading-5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                i === at ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {title}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
