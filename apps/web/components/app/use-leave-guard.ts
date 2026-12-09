"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * While `active`, a click on an in-app link asks first (`ask` resolves true to leave). The App Router
 * has no navigation-blocking hook, so this listens for link clicks in the capture phase, before
 * Next's `<Link>` handler, and navigates itself once the person agrees. Links that open elsewhere
 * (new tab, modifier keys, other origins, in-page anchors) are left alone; leaving the site or
 * reloading is covered by the form's `beforeunload`. The browser's Back button is not covered.
 */
export function useLeaveGuard(active: boolean, ask: () => Promise<boolean>): void {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const samePage = url.pathname === window.location.pathname && url.search === window.location.search;
      if (samePage && url.hash !== "") return;
      event.preventDefault();
      event.stopPropagation();
      void ask().then((leave) => {
        if (leave) router.push(`${url.pathname}${url.search}${url.hash}`);
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [active, ask, router]);
}
