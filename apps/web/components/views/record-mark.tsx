import type { CardSpec } from "@core/domain";
import { mediaUrl } from "@/lib/media/urls";
import { cn } from "@/lib/utils";
import { coverFace } from "@/lib/view-utils/card";
import { CoverIconGlyph } from "./cover-icons";
import { Avatar } from "./elements";
import type { ViewRecord } from "./types";

const SIZES = {
  sm: { box: "size-9", avatar: "text-sm", icon: "size-5" },
  lg: { box: "size-12 sm:size-16", avatar: "text-lg sm:text-2xl", icon: "size-7 sm:size-9" },
  xl: {
    box: "size-16 sm:size-24",
    avatar: "text-2xl sm:text-[2.25rem]",
    icon: "size-9 sm:size-12",
    px: "96px",
  },
} as const;

/**
 * A record's face wherever it appears outside its card: the card's avatar (people) or a swatch of
 * its cover (recipes): the photo, or the tint and dish icon. Decorative (empty alt): the title is
 * always printed beside it. Renders nothing for a pack whose cards have neither.
 */
export function RecordMark({
  cards,
  record,
  size = "lg",
  className,
}: {
  cards: CardSpec | undefined;
  record: ViewRecord;
  size?: keyof typeof SIZES;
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
        // biome-ignore lint/performance/noImgElement: a 96px swatch; the 480px stored size (spec 07)
        <img
          src={mediaUrl(face.photo.src, "s")}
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
