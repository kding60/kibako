import { cn } from "cn";
import type { ReactNode } from "react";
import { CoverIconGlyph } from "./cover-icons.tsx";
import type { CoverFace } from "./utils/card.ts";
import { humanize } from "./utils/format.ts";
import { useImageFailure } from "./utils/use-image-failure.ts";

const VARIANT = {
  // `sizes` are for the public site (max 74rem wide, padding 1rem, 2rem from sm) and follow the grid in
  // cards-view: 1 column, 2 from sm, 3 from lg, 4 from xl.
  card: {
    box: "aspect-[3/2]",
    sizes:
      "(min-width: 1280px) 268px, (min-width: 1024px) calc(33.33vw - 32px), (min-width: 640px) calc(50vw - 40px), calc(100vw - 32px)",
    label: "bottom-2.5 left-4 text-base",
    // The label's legibility shade: only the label's corner of the cover.
    scrim: "h-[30%]",
    // The dish icon scales with the box: the same share of it on every card width.
    icon: "w-[19%]",
  },
  // The page's slot: across the page on a phone, from md beside the title (detail-page-renderer).
  hero: {
    box: "aspect-[3/2]",
    sizes:
      "(min-width: 1280px) 593px, (min-width: 768px) calc(52.4vw - 50px), (min-width: 640px) calc(100vw - 64px), calc(100vw - 32px)",
    label: "bottom-4 left-5 text-[1.1875rem] sm:bottom-5 sm:left-6",
    scrim: "h-20 sm:h-24",
    icon: "w-[17%]",
  },
} as const;

/**
 * A note's cover, 3:2 with or without a photo so a mixed grid lines up. With one: the photo cropped to the
 * box, with a dark scrim only where the label sits. Without one, or when it fails to load: the tint with
 * the dish's line icon. The tint is always the background, so a photo still loading is never a hole.
 */
export function CoverBand({
  face,
  variant,
  eager = false,
  priority = false,
  children,
  className,
}: {
  face: CoverFace;
  variant: keyof typeof VARIANT;
  /** Load now instead of lazily: cards in the first row on a desktop. (The hero always does.) */
  eager?: boolean;
  /** Fetch first (`fetchPriority="high"`): the hero, and the first card (the likely largest paint). */
  priority?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const v = VARIANT[variant];
  const { label, icon } = face;
  const image = useImageFailure(face.photo?.src);
  const photo = face.photo && !image.failed ? face.photo : undefined;
  return (
    <div
      data-cover={photo ? "photo" : "tint"}
      style={face.style}
      className={cn(
        "relative isolate shrink-0 overflow-hidden bg-(--cover-bg) text-(--cover-ink)",
        v.box,
        className,
      )}
    >
      {photo ? (
        <>
          <img
            src={photo.src}
            srcSet={photo.srcSet}
            sizes={photo.srcSet ? v.sizes : undefined}
            alt={face.alt}
            decoding="async"
            loading={variant === "hero" || eager || priority ? "eager" : "lazy"}
            fetchPriority={variant === "hero" || priority ? "high" : undefined}
            ref={image.ref}
            onError={image.onError}
            className="absolute inset-0 -z-10 size-full object-cover object-center"
          />
          {label ? (
            <span
              aria-hidden
              className={cn("cover-scrim pointer-events-none absolute inset-x-0 bottom-0 -z-10", v.scrim)}
            />
          ) : null}
        </>
      ) : icon ? (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <CoverIconGlyph icon={icon} className={cn("cover-icon aspect-square h-auto opacity-70", v.icon)} />
        </span>
      ) : null}
      {label ? (
        <span
          className={cn("absolute font-heading italic first-letter:uppercase", photo && "on-photo", v.label)}
        >
          {humanize(label)}
        </span>
      ) : null}
      {children}
    </div>
  );
}
