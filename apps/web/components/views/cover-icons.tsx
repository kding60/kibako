import type { CoverIcon } from "@core/domain";
import {
  BowlChopsticksIcon,
  CakeSliceIcon,
  CookingPotIcon,
  EggFriedIcon,
  FishIcon,
  type LucideProps,
  SaladIcon,
  SoupIcon,
} from "lucide-react";
import type { ComponentType } from "react";

/**
 * A taco / wrap, drawn on Lucide's 24px grid with its round caps and joins so it sits with the
 * others: the folded shell as a half-moon, a wavy line of filling along its rim.
 */
function WrapIcon({ className, ...rest }: LucideProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={["lucide", className].filter(Boolean).join(" ")}
      {...rest}
    >
      <path d="M2 18a10 10 0 0 1 20 0z" />
      <path d="M4.4 12.4c1.2-1.1 2.1.3 3.2-.6s1.9-1.4 3-.7 2 .5 3 0 2-.2 3.1.7 1.6.3 2.7.6" />
    </svg>
  );
}

// One icon per kind of dish (the closed set in `coverIconSchema`, spec 01). All line icons in the
// same stroke; the pack's rules pick one, "dish" is the generic fallback.
const COVER_ICONS: Record<CoverIcon, ComponentType<LucideProps>> = {
  noodles: BowlChopsticksIcon,
  bowl: SoupIcon,
  salad: SaladIcon,
  cake: CakeSliceIcon,
  wrap: WrapIcon,
  pan: EggFriedIcon,
  fish: FishIcon,
  dish: CookingPotIcon,
};

export function CoverIconGlyph({ icon, className }: { icon: CoverIcon; className?: string }) {
  // Own keys only, like ViewIcon: a stale override can never resolve to Object's members.
  const Icon = Object.hasOwn(COVER_ICONS, icon) ? COVER_ICONS[icon] : CookingPotIcon;
  return <Icon aria-hidden className={className} />;
}
