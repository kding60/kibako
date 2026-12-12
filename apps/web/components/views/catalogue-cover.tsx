import { cn } from "@/lib/utils";

/**
 * A cover from a public catalogue (Open Library, TVmaze), loaded by the browser straight from the
 * provider: a plain <img> (the Next image optimiser would fetch and keep a copy on our server), no
 * referrer, lazy unless it is above the fold. Portrait, like a book on a shelf; decorative beside the
 * title, so its alt is empty unless the caller names it.
 */
export function CatalogueCover({
  src,
  alt = "",
  eager = false,
  className,
}: {
  src: string;
  alt?: string;
  eager?: boolean;
  className?: string;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: the provider serves the image; no optimiser copy
    <img
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      className={cn(
        "aspect-[2/3] shrink-0 rounded-[3px] bg-secondary object-cover shadow-(--shadow-card) ring-1 ring-foreground/10",
        className,
      )}
    />
  );
}
