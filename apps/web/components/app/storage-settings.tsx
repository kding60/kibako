"use client";

import { ImageOffIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { removePhotoAction } from "@/lib/actions/media";
import { formatBytes, formatReleaseDate, formatUsage, type MediaUsageDto } from "@/lib/media/messages";
import { mediaUrl } from "@/lib/media/urls";
import { useImageFailure } from "@/lib/media/use-image-failure";
import { cn } from "@/lib/utils";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";
import { StorageNotice } from "./photo-field";

export interface StoredPhotoRow {
  id: string;
  src: string;
  bytes: number;
  recordId: string;
  recordTitle: string;
  archived: boolean;
}

/**
 * Settings → Storage (spec 07 §5): a quiet meter ("86 MB of 200 MB used"), what is kept for undo
 * and when it is freed, the 80 / 95 / 100 % notices, and the largest photos with a way to remove
 * each from its record (an ordinary edit, so it can be undone from the record's history).
 */
export function StorageSettings({ usage, largest }: { usage: MediaUsageDto; largest: StoredPhotoRow[] }) {
  const share = usage.limitBytes > 0 ? Math.min(1, usage.usedBytes / usage.limitBytes) : 1;
  const strong = usage.level === "critical" || usage.level === "full";
  const shown = formatUsage(usage.usedBytes, usage.limitBytes);
  const room =
    usage.level === "full"
      ? "No room for another photo."
      : usage.photosLeft > 0
        ? `Room for about ${usage.photosLeft} more ${usage.photosLeft === 1 ? "photo" : "photos"} at the usual size.`
        : "";
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2.5">
        <p className="text-base">
          <span className="font-semibold tabular">{shown.used}</span> of{" "}
          <span className="tabular">{shown.limit}</span> used
          <span className="text-muted-foreground">
            , {usage.usedCount === 1 ? "1 photo" : `${usage.usedCount} photos`}
          </span>
        </p>
        {/* biome-ignore lint/a11y/useSemanticElements: a native <meter> cannot be themed alike across browsers; role="meter" (ARIA 1.2) carries the same semantics */}
        <div
          role="meter"
          aria-label="Photo storage used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          aria-valuetext={`${shown.used} of ${shown.limit}`}
          className="h-1.5 w-full max-w-[28rem] overflow-hidden rounded-full bg-foreground/[0.08]"
        >
          <div
            className={cn("h-full rounded-full", strong ? "bg-pending" : "bg-primary/70")}
            style={{ width: `${Math.max(share > 0 ? 1 : 0, Math.round(share * 1000) / 10)}%` }}
          />
        </div>
        <p className="max-w-[62ch] text-muted-foreground text-xs">
          {room}
          {usage.heldCount > 0
            ? `${room ? " " : ""}Another ${formatBytes(usage.heldBytes)} (${usage.heldCount === 1 ? "1 photo" : `${usage.heldCount} photos`} you replaced or removed) is kept so you can undo; it doesn't count, and is freed ${usage.holdDays} days after the change${usage.nextReleaseAt ? `, the first on ${formatReleaseDate(usage.nextReleaseAt)}` : ""}.`
            : `${room ? " " : ""}A photo you replace or remove is kept for ${usage.holdDays} days so you can undo, without counting.`}
        </p>
        {usage.unsavedCount > 0 ? (
          <p className="max-w-[62ch] text-muted-foreground text-xs">
            {usage.unsavedCount === 1 ? "1 upload" : `${usage.unsavedCount} uploads`} not saved to a recipe (
            {formatBytes(usage.unsavedBytes)}), freed within a day.
          </p>
        ) : null}
        <StorageNotice usage={usage} inSettings className="mt-1 max-w-[40rem]" />
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Largest photos</h3>
        {largest.length === 0 ? (
          <p className="text-muted-foreground">No photos yet. Add one when you edit a recipe.</p>
        ) : (
          <ul className="divide-y divide-rule border-rule border-y">
            {largest.map((p) => (
              <PhotoRow key={p.id} photo={p} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Plain words for a refused removal: never the server's message, which may name ids. */
function removeErrorMessage(code: string): string {
  switch (code) {
    case "INVALID_STATE":
      return "This recipe is archived. Restore it to remove its photo.";
    case "NOT_FOUND":
      return "This photo is no longer on a recipe. Refresh the page.";
    default:
      return "The photo couldn't be removed. Try again.";
  }
}

function PhotoRow({ photo }: { photo: StoredPhotoRow }) {
  const router = useRouter();
  const thumb = useImageFailure(photo.src);
  const [pending, startTransition] = useTransition();
  const [gone, setGone] = useState(false);
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();

  const remove = async () => {
    const yes = await confirm({
      title: `Remove the photo from ${photo.recordTitle}?`,
      description:
        "The recipe keeps everything else. The photo is kept for undo and no longer counts towards your storage.",
      confirmLabel: "Remove photo",
      cancelLabel: "Keep it",
      destructive: true,
    });
    if (!yes) return;
    startTransition(async () => {
      const res = await removePhotoAction({ mediaId: photo.id });
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(removeErrorMessage(res.error.code));
        return;
      }
      setGone(true);
      toast.success(`Removed the photo from ${photo.recordTitle}. Undo it from the recipe's history.`);
      router.refresh();
    });
  };

  if (gone) return null;
  return (
    <li className="flex min-h-16 items-center gap-4 py-2.5">
      {thumb.failed ? (
        <span
          aria-hidden
          className="flex aspect-[3/2] w-16 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground"
        >
          <ImageOffIcon className="size-4" />
        </span>
      ) : (
        // biome-ignore lint/performance/noImgElement: the stored 480px size (spec 07)
        <img
          ref={thumb.ref}
          src={mediaUrl(photo.src, "s")}
          alt=""
          loading="lazy"
          decoding="async"
          onError={thumb.onError}
          className="aspect-[3/2] w-16 shrink-0 rounded-md border border-border bg-muted object-cover"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Link href={`/records/${photo.recordId}`} className="link truncate font-medium">
          {photo.recordTitle}
        </Link>
        <span className="text-muted-foreground text-xs tabular">
          {formatBytes(photo.bytes)}
          {photo.archived ? ", archived recipe. Restore it to remove the photo." : ""}
        </span>
      </div>
      {/* An archived recipe isn't edited: restoring it comes first (said under its size, so the title keeps the room). */}
      {photo.archived ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          busy={pending}
          aria-label={`Remove the photo from ${photo.recordTitle}`}
          onClick={demo.guard(() => void remove())}
        >
          Remove
        </Button>
      )}
      {dialog}
    </li>
  );
}
