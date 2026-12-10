"use client";

import { RefreshCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { useDemo } from "@/components/app/demo";
import { Button } from "@/components/ui/button";
import type { RefreshPreviewResult } from "@/lib/actions/link-previews";

/** How often and how long the page looks again while a background fetch runs (no spinner, ever). */
const POLL_MS = 2000;
const POLL_TIMES = 6;

export type RefreshPreviewFn = () => Promise<RefreshPreviewResult>;

/**
 * The quiet line under a source link (spec 08 §6): when the preview is from, or that it is being
 * fetched; the "Refresh preview" button; and what went wrong, in a polite live region.
 */
export function LinkPreviewControls({
  refresh,
  fetchedLabel,
  waiting,
}: {
  refresh?: RefreshPreviewFn;
  /** "Dec 8": when the stored preview was fetched. */
  fetchedLabel?: string;
  /** A background fetch is (probably) running: say so (the page's one `LinkPreviewPoller` looks again). */
  waiting: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const demo = useDemo();

  const onRefresh = () =>
    startTransition(async () => {
      if (!refresh) return;
      setMessage(null);
      const res = await refresh();
      if (!res.ok) {
        if (res.readOnly) demo.prompt();
        else setMessage(res.message);
        return;
      }
      // A failed attempt keeps the earlier preview (and its date); say so instead of looking refreshed.
      if (res.message) setMessage(res.message);
      router.refresh();
    });

  const line = waiting ? "Fetching the preview…" : fetchedLabel ? `Preview from ${fetchedLabel}` : null;
  // While a background fetch runs, the button would only start a second one: offer it afterwards.
  const offerRefresh = refresh !== undefined && (!waiting || pending);
  if (!offerRefresh && !line) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
      {line ? <span className="tabular">{line}</span> : null}
      {offerRefresh ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 text-muted-foreground hover:text-foreground"
          busy={pending}
          onClick={demo.guard(onRefresh)}
        >
          <RefreshCwIcon aria-hidden />
          {pending ? "Refreshing…" : "Refresh preview"}
        </Button>
      ) : null}
      <p role="status" aria-live="polite" className="basis-full empty:hidden">
        {message}
      </p>
    </div>
  );
}

/**
 * Looks at the page again a few times while a background fetch runs (no spinner, ever). Rendered
 * once per page by the detail renderer, never by the block: the block can appear twice (sidebar and
 * end of page, one hidden by CSS), and each copy polling would double the re-renders.
 */
export function LinkPreviewPoller({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      router.refresh();
      if (n >= POLL_TIMES) clearInterval(id);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [active, router]);
  return null;
}
