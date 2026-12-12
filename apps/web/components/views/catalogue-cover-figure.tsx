"use client";

import { useState, useTransition } from "react";
import { useConfirm } from "@/components/app/confirm-dialog";
import { useDemo } from "@/components/app/demo";
import { Button } from "@/components/ui/button";
import type { RemoveCoverResult } from "@/lib/actions/covers";
import { CatalogueCover } from "./catalogue-cover";

/**
 * A record page's catalogue cover (2026-12-11): the provider's image, its credit linking to the
 * work's page there, and "Remove cover" when the record can be changed. A removed cover is not
 * looked up again until the title, creator or year changes.
 */
export function CatalogueCoverFigure({
  src,
  credit,
  sourceUrl,
  title,
  remove,
}: {
  src: string;
  credit: string;
  sourceUrl: string;
  title: string;
  remove?: () => Promise<RemoveCoverResult>;
}) {
  const demo = useDemo();
  const [dialog, confirm] = useConfirm();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const onRemove = async () => {
    if (!remove) return;
    // Asked before the transition: a confirm opened inside one never appears (see useConfirm).
    const sure = await confirm({
      title: "Remove this cover?",
      description: "Kibako won't look for another one unless you change the title, creator or year.",
      confirmLabel: "Remove cover",
      cancelLabel: "Keep it",
    });
    if (!sure) return;
    startTransition(async () => {
      setMessage(null);
      const res = await remove();
      if (!res.ok) {
        if (res.readOnly) demo.prompt();
        else setMessage(res.message);
        return;
      }
      // The figure (and this button) goes with the cover: focus moves to the page title.
      const title = document.querySelector<HTMLElement>("main h1");
      if (title) {
        title.tabIndex = -1;
        title.focus();
      }
    });
  };
  return (
    <>
      {dialog}
      <figure className="flex w-24 shrink-0 flex-col gap-2 sm:w-32">
        <CatalogueCover src={src} alt={`Cover of ${title}`} eager className="w-full" />
        <figcaption className="flex flex-col items-start gap-0.5 text-muted-foreground text-xs leading-snug">
          <span>
            From{" "}
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="link">
              {credit}
            </a>
          </span>
          {remove ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              busy={pending}
              onClick={onRemove}
              className="-ml-1 h-auto px-1 py-0.5 text-muted-foreground text-xs"
            >
              {pending ? "Removing…" : "Remove cover"}
            </Button>
          ) : null}
          {message ? (
            <span role="status" className="text-destructive">
              {message}
            </span>
          ) : null}
        </figcaption>
      </figure>
    </>
  );
}
