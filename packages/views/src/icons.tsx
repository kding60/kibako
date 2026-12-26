import {
  ArchiveIcon,
  BookmarkIcon,
  CakeIcon,
  CalendarCheckIcon,
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  FlameIcon,
  GiftIcon,
  HeartIcon,
  ListTodoIcon,
  type LucideIcon,
  MailIcon,
  MapPinIcon,
  MessageCircleIcon,
  MessageSquareIcon,
  PencilIcon,
  PhoneIcon,
  PinIcon,
  SparklesIcon,
  StarIcon,
  Trash2Icon,
  UserIcon,
  UsersIcon,
  UtensilsIcon,
  VideoIcon,
} from "lucide-react";

// View configs name lucide icons as strings; only this allow-list renders (unknown → no icon).
const ICONS: Record<string, LucideIcon> = {
  bookmark: BookmarkIcon,
  star: StarIcon,
  heart: HeartIcon,
  pin: PinIcon,
  check: CheckIcon,
  copy: CopyIcon,
  "external-link": ExternalLinkIcon,
  "message-square": MessageSquareIcon,
  archive: ArchiveIcon,
  trash: Trash2Icon,
  cake: CakeIcon,
  calendar: CalendarIcon,
  "calendar-check": CalendarCheckIcon,
  clock: ClockIcon,
  flame: FlameIcon,
  gift: GiftIcon,
  "map-pin": MapPinIcon,
  "message-circle": MessageCircleIcon,
  pencil: PencilIcon,
  sparkles: SparklesIcon,
  user: UserIcon,
  users: UsersIcon,
  utensils: UtensilsIcon,
  phone: PhoneIcon,
  video: VideoIcon,
  mail: MailIcon,
  "list-todo": ListTodoIcon,
};

export function ViewIcon({
  name,
  filled,
  className,
}: {
  name?: string;
  filled?: boolean;
  className?: string;
}) {
  // Own keys only: "constructor" / "__proto__" must not resolve to Object's members.
  const Icon = name !== undefined && Object.hasOwn(ICONS, name) ? ICONS[name] : undefined;
  if (!Icon) return null;
  return <Icon aria-hidden className={className} fill={filled ? "currentColor" : "none"} />;
}

/**
 * An icon beside a line of text (fact rows, signal lines, Home highlights): a box exactly one line
 * high (`1lh` of the surrounding text) with the 14px icon centred in it. Rows align their items to the
 * start, so the icon sits on the centre of the first line whether the text wraps or not, and every
 * row's icon shares the same left edge and size.
 */
export function LineIcon({ name, className }: { name?: string; className?: string }) {
  if (name === undefined || !Object.hasOwn(ICONS, name)) return null;
  return (
    <span aria-hidden className="flex h-[1lh] w-3.5 shrink-0 items-center justify-center">
      <ViewIcon name={name} className={className ?? "size-3.5"} />
    </span>
  );
}
