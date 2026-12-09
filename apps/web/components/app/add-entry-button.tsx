import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/**
 * "Add a touchpoint" under an empty (or one-entry) timeline: a link to the edit form narrowed to that
 * list's section, where a new row is added with focus in its first field (`editListHref`).
 */
export function AddEntryButton({ label, href }: { label: string; href: string }) {
  return (
    <Link href={href} className={buttonVariants({ variant: "outline", size: "sm" })}>
      <PlusIcon aria-hidden /> {label}
    </Link>
  );
}
