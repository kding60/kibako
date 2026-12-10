"use client";

import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { useDemo } from "./demo";

/**
 * "Add a touchpoint" under an empty (or one-entry) timeline: a link to the edit form narrowed to that
 * list's section, where a new row is added with focus in its first field (`editListHref`). In the
 * public demo it opens the demo dialog instead (spec 09).
 */
export function AddEntryButton({ label, href }: { label: string; href: string }) {
  const demo = useDemo();
  return (
    <Link href={href} onClick={demo.guardLink} className={buttonVariants({ variant: "outline", size: "sm" })}>
      <PlusIcon aria-hidden /> {label}
    </Link>
  );
}
