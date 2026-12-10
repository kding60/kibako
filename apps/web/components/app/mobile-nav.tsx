"use client";

import { MenuIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** Phone navigation: a "Menu" button in the top bar opens the rail as a sheet; it closes on navigation. */
export function MobileNav({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // biome-ignore lint/correctness/useExhaustiveDependencies: close whenever the route changes
  useEffect(() => setOpen(false), [pathname]);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger className="-mr-2 inline-flex h-11 items-center gap-2 rounded-md px-3 font-medium text-sm outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <MenuIcon aria-hidden className="size-4" />
        Menu
      </SheetTrigger>
      <SheetContent
        side="left"
        showCloseButton={false}
        onClick={(e) => {
          if (e.target instanceof Element && e.target.closest("a[href]")) setOpen(false);
        }}
        className="w-[min(20rem,86vw)] gap-0 overflow-y-auto border-sidebar-border bg-sidebar text-sidebar-foreground"
      >
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <SheetClose className="absolute top-3.5 right-3 inline-flex size-11 items-center justify-center rounded-md text-sidebar-foreground/85 outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <XIcon aria-hidden className="size-4" />
          <span className="sr-only">Close menu</span>
        </SheetClose>
        {children}
      </SheetContent>
    </Sheet>
  );
}
