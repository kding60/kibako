"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { parseTimeZone, timeZoneCookie } from "@/lib/time-zone";

/**
 * Keeps the `tz` cookie equal to the browser's time zone. When they differ (first visit, or the
 * laptop moved to another zone) it writes the cookie and refreshes the server-rendered page once,
 * so clock times and day headings are printed for where the viewer is. Renders nothing.
 */
export function TimeZoneSync({ serverTimeZone }: { serverTimeZone: string }) {
  const router = useRouter();
  useEffect(() => {
    const local = parseTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (local === serverTimeZone) return;
    // biome-ignore lint/suspicious/noDocumentCookie: one small preference cookie, like the theme
    document.cookie = timeZoneCookie(local);
    router.refresh();
  }, [serverTimeZone, router]);
  return null;
}
