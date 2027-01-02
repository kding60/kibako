import { cn } from "cn";
import type { ReactNode } from "react";
import { CoverIconGlyph } from "./cover-icons.tsx";
import { Editable } from "./fields/edit.tsx";
import type { CoverFace } from "./utils/card.ts";
import { humanize } from "./utils/format.ts";
import { useImageFailure } from "./utils/use-image-failure.ts";

const VARIANT = {
  card: {
    label: "bottom-2.5 left-4 text-base",
    // The label's legibility shade: only the label's corner of the cover.
    scrim: "h-[30%]",
    // The dish icon scales with the box: the same share of it on every card width.
    icon: "w-[19%]",
  },
  // The page's slot: across the page on a phone, from md beside the title (detail-page-renderer).
  hero: {
    label: "bottom-4 left-5 text-[1.1875rem] sm:bottom-5 sm:left-6",
    scrim: "h-20 sm:h-24",
    icon: "w-[17%]",
  },
} as const;

/**
 * A note's cover, 3:2 (2:3 for a type with tall ones) with or without a photo so a mixed grid lines up.
 * With one: the photo cropped to the box, with a dark scrim only where the label sits. Without one, or when it fails to load: the tint with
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
        face.tall ? "aspect-[2/3]" : "aspect-[3/2]",
        className,
      )}
    >
      {photo ? (
        <>
          <img
            src={photo.src}
            alt={face.alt}
            decoding="async"
            loading={variant === "hero" || eager || priority ? "eager" : "lazy"}
            fetchPriority={variant === "hero" || priority ? "high" : undefined}
            ref={image.ref}
            onError={image.onError}
            // A pixel over on every side, or the tint shows as a line when the box ends between two.
            className="absolute -inset-px -z-10 size-[calc(100%+2px)] max-w-none object-cover object-center"
          />
          {label && !face.tall ? (
            <span
              aria-hidden
              className={cn("cover-scrim pointer-events-none absolute inset-x-0 bottom-0 -z-10", v.scrim)}
            />
          ) : null}
        </>
      ) : icon ? (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <CoverIconGlyph
            icon={icon}
            className={cn("cover-icon aspect-square h-auto opacity-70", face.tall ? "w-[30%]" : v.icon)}
          />
        </span>
      ) : null}
      {label && face.tall ? (
        // A tag in the corner: posters have words of their own at the foot. The page says it beside the title.
        variant === "hero" ? null : (
          <span className="absolute top-2 left-2 max-w-[55%] truncate rounded-sm bg-card px-1.5 py-0.5 text-foreground text-xs shadow-(--shadow-card) ring-1 ring-(--scrim)/25 first-letter:uppercase dark:ring-foreground/40">
            {humanize(label)}
          </span>
        )
      ) : label ? (
        <span
          className={cn("absolute font-heading italic first-letter:uppercase", photo && "on-photo", v.label)}
        >
          {variant === "hero" && face.labelField ? (
            <Editable field={face.labelField}>
              {(now) => humanize(now === undefined ? label : [now].flat().join(", "))}
            </Editable>
          ) : (
            humanize(label)
          )}
        </span>
      ) : null}
      {children}
    </div>
  );
}
