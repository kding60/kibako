import { cn } from "@/lib/utils";

export type SpotIllustrationVariant = "cards" | "caught-up" | "search" | "connect" | "missing";

export type WelcomeMarkVariant = "file" | "bridge" | "keep";

/**
 * Single-weight ink and woodcut spot illustrations matching `icon.svg` and `BrandMark`:
 * rounded rectilinear wooden box and index cards, uniform 1.5px strokes, token-only fills so light
 * and dark ("desk by lamplight") work identically without a second asset.
 */
export function SpotIllustration({
  variant = "cards",
  className,
}: {
  variant?: SpotIllustrationVariant;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 160 108"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-28 w-44 shrink-0 text-foreground/80", className)}
    >
      {variant === "cards" ? <CardsScene /> : null}
      {variant === "caught-up" ? <CaughtUpScene /> : null}
      {variant === "search" ? <SearchScene /> : null}
      {variant === "connect" ? <ConnectScene /> : null}
      {variant === "missing" ? <MissingScene /> : null}
    </svg>
  );
}

/** Empty pack: an open wooden box with two blank index cards resting ready. */
function CardsScene() {
  return (
    <>
      {/* Ground line */}
      <path d="M18 92h124" opacity="0.28" />
      {/* Back tinted card peeking up */}
      <g transform="rotate(4 92 48)">
        <rect x="44" y="16" width="76" height="48" rx="4" className="fill-(--tint-6)" />
        <path d="M54 27h24" opacity="0.45" />
      </g>
      {/* Front tabbed index card */}
      <g transform="rotate(-2.5 76 52)">
        <path
          d="M36 28a4 4 0 0 1 4-4h20a3 3 0 0 1 2.4 1.2l2.2 2.8H112a4 4 0 0 1 4 4v40a4 4 0 0 1-4 4H40a4 4 0 0 1-4-4Z"
          className="fill-card"
        />
        <path d="M48 40h54M48 49h38M48 58h26" opacity="0.45" />
      </g>
      {/* Front wooden box wall */}
      <rect x="26" y="54" width="108" height="38" rx="4.5" className="fill-card" />
      {/* Label plate / brass pull */}
      <rect x="65" y="66" width="30" height="12" rx="2" className="fill-(--tint-6)" />
      <path d="M72 72h16" opacity="0.55" />
      {/* Subtle woodcut grain ticks */}
      <path d="M35 64h14M35 83h19M111 64h14M106 83h19" opacity="0.25" />
    </>
  );
}

/** Suggestions empty: a closed wooden box with a bay-green seal beside it. */
function CaughtUpScene() {
  return (
    <>
      <path d="M18 92h124" opacity="0.28" />
      {/* Closed wooden box */}
      <path d="M68 38v-5.5a3.5 3.5 0 0 1 3.5-3.5h17a3.5 3.5 0 0 1 3.5 3.5V38" />
      <rect x="30" y="38" width="100" height="11" rx="3" className="fill-(--tint-6)" />
      <rect x="34" y="49" width="92" height="43" rx="4" className="fill-card" />
      {/* Box clasp & grain */}
      <rect x="72" y="59" width="16" height="9" rx="1.75" className="fill-(--tint-6)" />
      <path d="M43 60h16M43 81h20M101 60h16M97 81h20" opacity="0.25" />
      {/* Bay-green settled check seal */}
      <g className="text-primary">
        <circle cx="122" cy="76" r="14" className="fill-card" />
        <circle cx="122" cy="76" r="10.5" strokeDasharray="2.5 2.5" opacity="0.45" />
        <path d="m117 76.5 3.3 3.3 6.7-7.3" />
      </g>
    </>
  );
}

/** Search / filter empty: fanned index cards under a resting magnifying glass. */
function SearchScene() {
  return (
    <>
      <path d="M20 92h120" opacity="0.28" />
      {/* Back tinted card */}
      <g transform="rotate(-4 74 52)">
        <rect x="30" y="24" width="84" height="56" rx="4" className="fill-(--tint-6)" />
      </g>
      {/* Front ruled card */}
      <g transform="rotate(1.5 82 56)">
        <rect x="36" y="30" width="84" height="56" rx="4" className="fill-card" />
        <path d="M48 44h36M48 54h48M48 64h30M48 74h20" opacity="0.4" />
      </g>
      {/* Magnifying glass resting over the corner */}
      <circle cx="104" cy="48" r="18" className="fill-card" />
      <circle cx="104" cy="48" r="13" opacity="0.22" />
      <path d="M98 44h12M98 51h8" opacity="0.45" />
      <path d="m117.5 61.5 14 14" strokeWidth="2.25" />
    </>
  );
}

/** Home empty (new user): assistant diamond sending a fresh index card into the wooden box. */
function ConnectScene() {
  return (
    <>
      <path d="M18 92h124" opacity="0.28" />
      {/* Assistant diamond (matches Provenance mark) */}
      <g className="text-agent">
        <path d="M32 34 40 42 32 50 24 42Z" fill="currentColor" stroke="none" />
        <circle cx="32" cy="42" r="14" strokeDasharray="2.5 3" opacity="0.45" />
      </g>
      {/* Dotted filing arc */}
      <path d="M47 36c13-11 29-11 41-2" strokeDasharray="2.5 3.5" opacity="0.55" />
      {/* Small card in motion */}
      <g transform="rotate(8 96 42)">
        <rect x="80" y="26" width="38" height="28" rx="3" className="fill-(--tint-6)" />
        <path d="M87 35h20M87 42h14" opacity="0.55" />
      </g>
      {/* Wooden box waiting below */}
      <rect x="64" y="54" width="70" height="38" rx="4" className="fill-card" />
      <rect x="89" y="66" width="20" height="9" rx="1.75" className="fill-(--tint-6)" />
      <path d="M72 64h10M72 82h14M116 64h10M112 82h14" opacity="0.25" />
    </>
  );
}

/** Not found / missing record: open box with a blank tabbed card pulled halfway out. */
function MissingScene() {
  return (
    <>
      <path d="M18 92h124" opacity="0.28" />
      {/* Open box back */}
      <rect x="34" y="42" width="92" height="50" rx="4" className="fill-(--tint-6)" />
      {/* Empty dashed slot where the missing card would sit */}
      <rect
        x="48"
        y="22"
        width="64"
        height="40"
        rx="3.5"
        strokeDasharray="3.5 3.5"
        className="fill-card"
        opacity="0.7"
      />
      {/* Front box wall */}
      <rect x="30" y="54" width="100" height="38" rx="4.5" className="fill-card" />
      <rect x="66" y="66" width="28" height="11" rx="2" className="fill-(--tint-6)" />
      <path d="M40 64h14M40 82h18M106 64h14M102 82h18" opacity="0.25" />
    </>
  );
}

/**
 * Small single-weight editorial marks (40×40) for the welcome page's three pillars, drawn in the
 * same stroke weight and box vocabulary as `BrandMark` and `SpotIllustration`.
 */
export function WelcomeMark({ variant, className }: { variant: WelcomeMarkVariant; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-10 text-foreground/85", className)}
    >
      {variant === "file" ? (
        <>
          {/* Card slipping into the box */}
          <rect x="11" y="7" width="18" height="14" rx="2" className="fill-(--tint-6)" />
          <path d="M15 12h10M15 16h6" opacity="0.55" />
          {/* Wooden box front */}
          <rect x="6" y="18" width="28" height="16" rx="2.5" className="fill-card" />
          <path d="M15.5 25.5h9" opacity="0.55" />
          {/* Tiny assistant diamond */}
          <path
            d="M33 7.5 36 10.5 33 13.5 30 10.5Z"
            fill="currentColor"
            stroke="none"
            className="text-agent"
          />
        </>
      ) : null}
      {variant === "bridge" ? (
        <>
          {/* Chat / assistant slip */}
          <rect x="3" y="11" width="12" height="14" rx="2.25" className="fill-(--tint-6)" />
          <path d="M6.5 16h5M6.5 19.5h3.5" opacity="0.55" />
          {/* Connector with agent diamond */}
          <path d="M15 20h10" strokeDasharray="1.75 2.25" opacity="0.55" />
          <path
            d="M20 17.5 22.5 20 20 22.5 17.5 20Z"
            fill="currentColor"
            stroke="none"
            className="text-agent"
          />
          {/* Wooden box */}
          <path d="M28.5 16v-2a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5v2" />
          <rect x="25" y="16" width="12" height="15" rx="2" className="fill-card" />
          <path d="M28.25 21.5h5.5M28.25 25h3.5" opacity="0.55" />
        </>
      ) : null}
      {variant === "keep" ? (
        <>
          {/* Wooden box */}
          <path d="M15.5 12v-2a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v2" />
          <rect x="6" y="12" width="28" height="21" rx="2.75" className="fill-card" />
          <path d="M11 19h5M11 26h4M24 19h5M25 26h4" opacity="0.3" />
          {/* Bay-green padlock clasp */}
          <g className="text-primary">
            <path d="M17.5 21v-2a2.5 2.5 0 0 1 5 0v2" />
            <rect x="15.5" y="21" width="9" height="7" rx="1.5" className="fill-(--tint-6)" />
          </g>
        </>
      ) : null}
    </svg>
  );
}
