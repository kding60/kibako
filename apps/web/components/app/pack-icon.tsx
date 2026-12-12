import {
  BookOpenIcon,
  ChefHatIcon,
  FolderIcon,
  HeartIcon,
  LibraryIcon,
  type LucideIcon,
  NotebookIcon,
  UsersIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  users: UsersIcon,
  "chef-hat": ChefHatIcon,
  "book-open": BookOpenIcon,
  notebook: NotebookIcon,
  heart: HeartIcon,
  library: LibraryIcon,
};

export function PackIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? FolderIcon;
  return <Icon aria-hidden className={className} />;
}
