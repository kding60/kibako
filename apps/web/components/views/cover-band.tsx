"use client";

import type { ReactNode } from "react";
import { mediaSrcSet, mediaUrl } from "@/lib/media/urls";
import { useImageFailure } from "@/lib/media/use-image-failure";
import { cn } from "@/lib/utils";
import type { CoverFace } from "@/lib/view-utils/card";
import { humanize } from "@/lib/view-utils/format";
import { CoverIconGlyph } from "./cover-icons";

/**
 * Sizes (photo-first covers, 2026-12-07 round 2). Covers keep a photographic aspect instead of a
 * fixed strip: the demo photos are 3:2, and a 3:2 box shows them whole.
 */
const VARIANT = {
  // A card's cover: 3:2 with or without a photo, so a mixed grid lines up. `sizes` follows the
  // cover grid (cards-view, 2026-12-08: 1 column below 640px, 2 from sm, 3 from lg, 4 from xl; gap
  // 1rem) in the app's main column (padding 1rem / 2rem from sm / 3rem from lg / 4rem from xl, the
  // 15rem sidebar from lg, at most 70rem wide, reached at 1488px). Measured card widths: 358px at
  // 390, 344 at 768, 218 at 1024, 216 at 1280, 256 at 1440, 268 from 1488.
  card: {
    box: "aspect-[3/2]",
    sizes:
      "(min-width: 1488px) 268px, (min-width: 1280px) calc(25vw - 104px), (min-width: 1024px) calc(33.33vw - 123px), (min-width: 640px) calc(50vw - 40px), calc(100vw - 32px)",
    label: "bottom-2.5 left-4 text-base",
    // The label's legibility shade: only the label's corner of the cover (round 3).
    scrim: "h-[30%]",
    // The dish icon scales with the box: the same share of it on every card width.
    icon: "w-[19%]",
  },
  // The recipe page's 3:2 slot, photo or not (2026-12-08: a recipe without a photo gets the same
  // slot, filled with its tint, dish icon and cuisine label). On phones it leads the page across the
  // column; from md it sits beside the title, 1.1fr of two columns (1.2fr from xl): ≈352px at 768,
  // 486 at 1023, 344 at 1024 (the sidebar arrives), 480 at 1280, 567 at 1440, 593 from 1488
  // (detail-page-renderer).
  hero: {
    box: "aspect-[3/2]",
    sizes:
      "(min-width: 1488px) 37rem, (min-width: 1280px) calc(54.5vw - 13.6rem), (min-width: 1024px) calc(52.4vw - 12rem), (min-width: 768px) calc(52.4vw - 3.1rem), (min-width: 640px) calc(100vw - 4rem), calc(100vw - 2rem)",
    label: "bottom-4 left-5 text-[1.1875rem] sm:bottom-5 sm:left-6",
    scrim: "h-20 sm:h-24",
    icon: "w-[17%]",
  },
} as const;

/**
 * A record's cover (recipe photos, 2026-12-07; uploads 2026-12-08). With a photo: the uploaded photo
 * as a plain `<img srcset>` of its three stored sizes (spec 07), cropped to the box
 * (`object-fit: cover`, centred), with a short dark scrim at the bottom only where the label sits,
 * so the label reads on any photo. Without one: the cuisine's tint, flat, with the dish's line icon
 * in the middle. The label sits bottom-left in both. `children` (e.g. the bookmark) go top-right.
 * The tint is the background in both cases, so a photo still loading shows the tint, never a hole;
 * a photo that fails to load (deleted, or the session expired) falls back to the tint and icon.
 * The box is 3:2 either way, so a recipe without a photo has exactly the same shape (2026-12-08).
 * With `caption` (the photo's credit) the band is wrapped in a `<figure>` whose caption shows only
 * while the photo does: a credit under the fallback tint would credit nothing.
 */
export function CoverBand({
  face,
  variant,
  eager = false,
  priority = false,
  children,
  className,
  caption,
  figureClassName,
}: {
  face: CoverFace;
  variant: keyof typeof VARIANT;
  /** Load now instead of lazily: cards in the first row on a desktop. (The hero always does.) */
  eager?: boolean;
  /** Fetch first (`fetchPriority="high"`): the hero, and the first card (the likely largest paint). */
  priority?: boolean;
  children?: ReactNode;
  className?: string;
  /** Shown under the band while the photo shows (wraps the band in a `<figure>`). */
  caption?: ReactNode;
  figureClassName?: string;
}) {
  const v = VARIANT[variant];
  const { label, icon } = face;
  const image = useImageFailure(face.photo?.src);
  const photo = face.photo && !image.failed ? face.photo : undefined;
  const band = (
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
          {/* biome-ignore lint/performance/noImgElement: stored sizes + srcset; no optimizer (spec 07) */}
          <img
            src={mediaUrl(photo.src, "m")}
            srcSet={mediaSrcSet(photo.src)}
            sizes={v.sizes}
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
  if (caption === undefined) return band;
  return (
    <figure className={figureClassName}>
      {band}
      {photo ? caption : null}
    </figure>
  );
}
