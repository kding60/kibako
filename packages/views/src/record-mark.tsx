import type { CardSpec } from "@core/domain";
import { cn } from "cn";
import { CoverIconGlyph } from "./cover-icons.tsx";
import { Avatar } from "./elements.tsx";
import type { ViewRecord } from "./types.ts";
import { coverFace } from "./utils/card.ts";

const SIZES = {
  sm: { box: "size-9", avatar: "text-sm", icon: "size-5" },
  xl: {
    box: "size-16 sm:size-24",
    avatar: "text-2xl sm:text-[2.25rem]",
    icon: "size-9 sm:size-12",
  },
} as const;

/**
 * A record's face wherever it appears outside its card: the card's avatar (people) or a swatch of
 * its cover (recipes): the photo, or the tint and dish icon. Decorative (empty alt): the title is
 * always printed beside it. Renders nothing for a type whose cards have neither.
 */
export function RecordMark({
  cards,
  record,
  size,
  className,
}: {
  cards: CardSpec | undefined;
  record: ViewRecord;
  size: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  const avatar = cards?.header.left?.find((e) => e.type === "avatar");
  if (avatar?.type === "avatar") {
    return <Avatar element={avatar} record={record} className={cn(s.box, s.avatar, className)} />;
  }
  const cover = cards?.cover;
  if (!cover) return null;
  const face = coverFace(cover, record.data, record.title ?? "");
  return (
    <span
      aria-hidden
      style={face.style}
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-(--cover-ink)/15 bg-(--cover-bg) text-(--cover-ink)",
        s.box,
        className,
      )}
    >
      {face.photo ? (
        <img
          src={face.photo.thumb ?? face.photo.src}
          alt=""
          decoding="async"
          loading="lazy"
          className="size-full object-cover"
        />
      ) : face.icon ? (
        <CoverIconGlyph icon={face.icon} className={cn("cover-icon opacity-70", s.icon)} />
      ) : null}
    </span>
  );
}
