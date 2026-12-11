"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { FRAME } from "./frame";

export interface Slide {
  title: string;
  body: string;
  /** The picture, rendered on the server (light/dark, phone/wide). */
  image: React.ReactNode;
}

/**
 * A scroll-snap carousel: swipe, scroll, or use the tabs and arrows. The track works before hydration
 * and without script. The tab row names every slide, so nothing is hidden behind "next".
 */
export function Carousel({ label, slides }: { label: string; slides: Slide[] }) {
  const track = useRef<HTMLElement>(null);
  const jumping = useRef(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // A jump from a tab scrolls past the slides in between: don't light up each one.
        if (jumping.current) return;
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { root: el, threshold: 0.6 },
    );
    for (const child of el.children) observer.observe(child);
    const settle = () => {
      jumping.current = false;
    };
    el.addEventListener("scrollend", settle);
    return () => {
      observer.disconnect();
      el.removeEventListener("scrollend", settle);
    };
  }, []);

  function go(index: number) {
    const el = track.current;
    const target = el?.children[index] as HTMLElement | undefined;
    if (!el || !target) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const left = target.offsetLeft - el.offsetLeft;
    jumping.current = smooth && Math.abs(el.scrollLeft - left) > 1;
    el.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
    setActive(index);
  }

  // aria-disabled, not disabled: a disabled button drops keyboard focus to <body>.
  const arrow =
    "flex size-9 items-center justify-center rounded-md border border-rule text-foreground outline-none transition-colors hover:bg-accent aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring";
  const first = active === 0;
  const last = active === slides.length - 1;

  return (
    <section aria-roledescription="carousel" aria-label={label}>
      <div className="flex items-end justify-between gap-6 border-rule border-b">
        <div className="-mx-5 -mb-px flex gap-6 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {slides.map((s, i) => (
            <button
              key={s.title}
              type="button"
              onClick={() => go(i)}
              aria-current={i === active ? "true" : undefined}
              className={cn(
                "h-11 shrink-0 whitespace-nowrap border-b-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                i === active
                  ? "border-foreground font-semibold text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {s.title}
            </button>
          ))}
        </div>
        <div className="hidden shrink-0 gap-2 pb-1.5 sm:flex">
          <button
            type="button"
            className={arrow}
            aria-disabled={first}
            onClick={() => first || go(active - 1)}
          >
            <ChevronLeftIcon aria-hidden className="size-4" />
            <span className="sr-only">Previous</span>
          </button>
          <button type="button" className={arrow} aria-disabled={last} onClick={() => last || go(active + 1)}>
            <ChevronRightIcon aria-hidden className="size-4" />
            <span className="sr-only">Next</span>
          </button>
        </div>
      </div>

      {/* A scrolling region: named, and reachable so arrow keys scroll it. */}
      <section
        ref={track}
        aria-label="Slides"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-reachable.
        tabIndex={0}
        className="-mx-5 mt-8 flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-contain px-5 pb-2 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring sm:mx-0 sm:gap-8 sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((s, i) => (
          // biome-ignore lint/a11y/useSemanticElements: the APG carousel pattern: a slide is a group, not a form fieldset.
          <div
            key={s.title}
            data-index={i}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}: ${s.title}`}
            className={cn(
              "flex w-[85%] shrink-0 snap-center flex-col gap-5 transition-opacity sm:w-full lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] lg:items-start lg:gap-12",
              // On a phone the next slide peeks in: quiet until it is the one in view.
              i === active ? "opacity-100" : "opacity-50 sm:opacity-100",
            )}
          >
            <div className="order-last lg:order-none lg:pt-2">
              {/* The tab above names the slide; the caption says what is in it. */}
              <p className="max-w-[40ch] text-pretty text-muted-foreground">{s.body}</p>
            </div>
            <figure className={FRAME}>{s.image}</figure>
          </div>
        ))}
      </section>
    </section>
  );
}
