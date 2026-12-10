"use client";

import { MEDIA_SRC_PATTERN } from "@core/domain/client";
import { CameraIcon, CircleAlertIcon, ImagePlusIcon } from "lucide-react";
import Link from "next/link";
import { createContext, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { discardUpload, prepareImage, UploadHandle, uploadPhoto } from "@/lib/media/client";
import { formatUsage, type MediaUsageDto, storageFullMessage } from "@/lib/media/messages";
import { mediaUrl } from "@/lib/media/urls";
import { useImageFailure } from "@/lib/media/use-image-failure";
import { useMountedRef } from "@/lib/use-mounted";
import { cn } from "@/lib/utils";
import { isPlainObject } from "@/lib/view-utils/objects";
import { plainError } from "@/lib/view-utils/schema-form";
import { useDemo } from "./demo";

/** What a form needs to offer photo uploads (spec 07). Without it a photo field is not shown. */
export interface PhotoFieldOptions {
  /** Storage use when the form opened (null: unknown, no notice). */
  usage: MediaUsageDto | null;
  /** The record's title as typed in the form right now: a new photo's description starts as it. */
  title: string;
  /** Test seams; the browser implementations by default. */
  prepare?: typeof prepareImage;
  upload?: typeof uploadPhoto;
  discard?: typeof discardUpload;
}

export const PhotoFieldContext = createContext<PhotoFieldOptions | null>(null);

export const STORAGE_HREF = "/settings#storage";

interface Photo {
  src: string;
  alt: string;
  credit?: { author: string; license?: string; source_url: string };
  /** Spec 08: taken by the server from the record's source link; kept when the alt text is edited. */
  origin?: "source_link";
}

function asPhoto(value: unknown): Photo | undefined {
  if (!isPlainObject(value) || typeof value.src !== "string") return undefined;
  const credit = isPlainObject(value.credit) ? (value.credit as Photo["credit"]) : undefined;
  return {
    src: value.src,
    alt: typeof value.alt === "string" ? value.alt : "",
    ...(credit ? { credit } : {}),
    ...(value.origin === "source_link" ? { origin: "source_link" as const } : {}),
  };
}

type Phase =
  | { kind: "idle" }
  | { kind: "preparing"; preview?: string }
  | { kind: "uploading"; preview: string; progress: number }
  | { kind: "processing"; preview: string };

/**
 * The photo control (spec 07, forms): a drop zone with "Choose a photo" (and "Take a photo" on touch
 * screens), then a 3:2 preview with Replace / Remove and the required description, prefilled with
 * the title. The upload runs on its own: a refused or failed upload says why here and never touches
 * the rest of the form, which can always be saved without the photo.
 */
export function PhotoField({
  value,
  onChange,
  pointer,
  label,
  errors,
  options,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  /** JSON Pointer of the field ("/photo"). */
  pointer: string;
  label: string;
  errors: Map<string, string[]>;
  options: PhotoFieldOptions;
}) {
  const id = useId();
  const photo = asPhoto(value);
  const prepare: typeof prepareImage =
    options.prepare ?? (async (file) => (await import("@/lib/media/client")).prepareImage(file));
  const upload: typeof uploadPhoto =
    options.upload ??
    ((blob, onProgress): UploadHandle => {
      let aborted = false;
      let inner: UploadHandle | null = null;
      const done = import("@/lib/media/client").then((m) => {
        if (aborted)
          return {
            ok: false as const,
            error: { code: "BAD_REQUEST" as const, message: "Upload cancelled." },
          };
        inner = m.uploadPhoto(blob, onProgress);
        return inner.done;
      });
      return {
        done,
        abort: () => {
          aborted = true;
          inner?.abort();
        },
      };
    });
  const discard: typeof discardUpload =
    options.discard ??
    ((src) => {
      void import("@/lib/media/client").then((m) => m.discardUpload(src));
    });
  const demo = useDemo();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [problem, setProblem] = useState<string | null>(null);
  const [usage, setUsage] = useState<MediaUsageDto | null>(options.usage);
  // Fresh numbers from the server (a refreshed page) replace the ones the last upload reported.
  const [usageProp, setUsageProp] = useState(options.usage);
  if (usageProp !== options.usage) {
    setUsageProp(options.usage);
    setUsage(options.usage);
  }
  const [dragging, setDragging] = useState(false);
  const [fresh, setFresh] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const altInput = useRef<HTMLInputElement>(null);
  const abortRef = useRef<(() => void) | null>(null);
  const previewUrl = useRef<string | null>(null);
  // The description follows the title while it is still the title it was prefilled with.
  const altFollowsTitle = useRef(false);
  const focusAfter = useRef<"alt" | "choose" | null>(null);
  // The upload this control made that the form hasn't saved yet: replacing or removing it discards
  // it on the server right away (a saved one is refused there, so this is always safe).
  const unsaved = useRef<string | null>(null);
  const mounted = useMountedRef();

  const busy = phase.kind !== "idle";
  const altName = `${pointer.slice(1)}/alt`;
  const altErrors = errors.get(`${pointer}/alt`);
  const fieldErrors = [...(errors.get(pointer) ?? []), ...(errors.get(`${pointer}/src`) ?? [])];

  const dropPreview = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  };
  // Leaving the form mid-upload stops it and frees the preview.
  useEffect(
    () => () => {
      abortRef.current?.();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );

  const title = options.title.trim();
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the title only
  useEffect(() => {
    if (!photo || !altFollowsTitle.current || title === "" || photo.alt === title) return;
    onChange({ ...photo, alt: title });
  }, [title]);

  useEffect(() => {
    if (focusAfter.current === "alt") altInput.current?.focus();
    if (focusAfter.current === "choose") chooseButton.current?.focus();
    focusAfter.current = null;
  });

  async function start(file: File) {
    if (busy) return;
    setProblem(null);
    setPhase({ kind: "preparing" });
    const prepared = await prepare(file);
    if (!mounted.current) return;
    if (!prepared.ok) {
      setPhase({ kind: "idle" });
      setProblem(prepared.message);
      return;
    }
    dropPreview();
    const preview = URL.createObjectURL(prepared.blob);
    previewUrl.current = preview;
    setPhase({ kind: "uploading", preview, progress: 0 });
    const handle = upload(prepared.blob, (fraction) =>
      setPhase(
        fraction >= 1 ? { kind: "processing", preview } : { kind: "uploading", preview, progress: fraction },
      ),
    );
    abortRef.current = handle.abort;
    const res = await handle.done;
    abortRef.current = null;
    if (!mounted.current) {
      // The form went away mid-upload: the upload it finished anyway is nobody's; free it.
      if (res.ok) discard(res.src);
      return;
    }
    setPhase({ kind: "idle" });
    dropPreview();
    if (!res.ok) {
      if (demo.refused(res.error)) return;
      if (res.error.usage) setUsage(res.error.usage);
      setProblem(res.error.message);
      return;
    }
    setUsage(res.usage);
    setFresh(true);
    if (unsaved.current && unsaved.current !== res.src) discard(unsaved.current);
    unsaved.current = res.src;
    const keepAlt = photo && photo.alt.trim() !== "" && !altFollowsTitle.current;
    altFollowsTitle.current = !keepAlt && title !== "";
    // A new photo drops the old one's credit: it belonged to that picture.
    onChange({ src: res.src, alt: keepAlt ? photo.alt : title });
    if (!photo) focusAfter.current = "alt";
  }

  const onFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void start(file);
  };

  const remove = () => {
    if (unsaved.current && photo?.src === unsaved.current) {
      discard(unsaved.current);
      unsaved.current = null;
    }
    setProblem(null);
    setFresh(false);
    altFollowsTitle.current = false;
    focusAfter.current = "choose";
    onChange(undefined);
  };

  const shownPreview = phase.kind === "idle" ? undefined : "preview" in phase ? phase.preview : undefined;
  const stored = photo && MEDIA_SRC_PATTERN.test(photo.src) ? photo.src : undefined;
  const storedImage = useImageFailure(stored);
  const storedSrc = storedImage.failed ? undefined : stored;
  const status =
    phase.kind === "preparing"
      ? "Preparing the photo…"
      : phase.kind === "uploading"
        ? `Uploading, ${Math.round(phase.progress * 100)}%`
        : phase.kind === "processing"
          ? "Finishing…"
          : fresh && photo
            ? "New photo. It's kept when you save."
            : "";

  const pickers = (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );

  const cameraButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      busy={busy}
      className="hidden pointer-coarse:inline-flex"
      onClick={demo.guard(() => cameraInput.current?.click())}
    >
      <CameraIcon aria-hidden /> Take a photo
    </Button>
  );

  return (
    <fieldset
      data-pointer={pointer}
      aria-describedby={`${id}-status`}
      className="flex min-w-0 flex-col gap-4"
    >
      <legend className="sr-only">{label}</legend>
      {pickers}
      {photo || shownPreview ? (
        <div className="grid min-w-0 gap-x-6 gap-y-4 @lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <div className="relative aspect-[3/2] w-full max-w-[22rem] overflow-hidden rounded-lg border border-border bg-muted shadow-(--shadow-card)">
            {shownPreview ? (
              // biome-ignore lint/performance/noImgElement: a local preview of the file being sent
              <img src={shownPreview} alt="" className="size-full object-cover opacity-60" />
            ) : storedSrc ? (
              // biome-ignore lint/performance/noImgElement: the stored 480px size (spec 07)
              <img
                src={mediaUrl(storedSrc, "s")}
                alt={photo?.alt ? `Current photo: ${photo.alt}` : "Current photo"}
                className="size-full object-cover"
                ref={storedImage.ref}
                onError={storedImage.onError}
              />
            ) : (
              <span className="flex size-full items-center justify-center px-4 text-center text-muted-foreground text-xs">
                No preview for this photo. Replace it or remove it.
              </span>
            )}
            {phase.kind === "uploading" || phase.kind === "processing" ? (
              <div
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={phase.kind === "processing" ? 100 : Math.round(phase.progress * 100)}
                className="absolute inset-x-3 bottom-3 h-1.5 overflow-hidden rounded-full bg-card/80"
              >
                <div
                  className={cn(
                    "h-full rounded-full bg-primary transition-[width] duration-150",
                    phase.kind === "processing" && "motion-safe:animate-pulse",
                  )}
                  style={{
                    width: `${phase.kind === "processing" ? 100 : Math.round(phase.progress * 100)}%`,
                  }}
                />
              </div>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {photo ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-alt`} className="font-semibold text-sm">
                  Describe the photo{" "}
                  <span className="font-normal text-muted-foreground text-xs">(required)</span>
                </label>
                <p id={`${id}-alt-hint`} className="text-muted-foreground text-xs">
                  Read aloud to people who can't see it. Say first what it shows.
                </p>
                <input
                  ref={altInput}
                  id={`${id}-alt`}
                  name={altName}
                  autoComplete="off"
                  aria-required
                  aria-invalid={altErrors ? true : undefined}
                  aria-describedby={[`${id}-alt-hint`, altErrors ? `${id}-alt-err` : null]
                    .filter(Boolean)
                    .join(" ")}
                  maxLength={300}
                  className="field"
                  value={photo.alt}
                  onChange={(e) => {
                    altFollowsTitle.current = false;
                    onChange({ ...photo, alt: e.target.value });
                  }}
                />
                {altErrors ? (
                  <p id={`${id}-alt-err`} className="font-medium text-destructive text-xs">
                    {altErrors.map(plainError).join(" ")}
                  </p>
                ) : null}
                {photo.credit ? (
                  <p className="text-muted-foreground text-xs">
                    {photo.origin === "source_link"
                      ? `Photo from ${photo.credit.author}, added from the recipe's link.`
                      : `Credit: ${photo.credit.author}${photo.credit.license ? `, ${photo.credit.license}` : ""}`}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {busy ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => abortRef.current?.()}>
                  Cancel upload
                </Button>
              ) : (
                <>
                  <Button
                    ref={chooseButton}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={demo.guard(() => fileInput.current?.click())}
                  >
                    <ImagePlusIcon aria-hidden /> Replace photo
                  </Button>
                  {cameraButton}
                  <Button type="button" variant="ghost" size="sm" onClick={remove}>
                    Remove photo
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a pointer shortcut; the buttons inside are the keyboard and screen-reader path
        <div
          data-dragging={dragging || undefined}
          onDragEnter={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragging(true);
            }
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex min-w-0 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors",
            dragging ? "border-primary bg-primary/5" : "border-input bg-card/40",
          )}
        >
          <ImagePlusIcon aria-hidden className="size-7 text-muted-foreground" />
          <p className="text-sm">
            <span className="pointer-coarse:hidden">Drop a photo here, or choose one.</span>
            <span className="hidden pointer-coarse:inline">Add a photo.</span>
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              ref={chooseButton}
              type="button"
              variant="outline"
              size="sm"
              busy={busy}
              onClick={demo.guard(() => fileInput.current?.click())}
            >
              <ImagePlusIcon aria-hidden /> Choose a photo
            </Button>
            {cameraButton}
          </div>
          <p className="max-w-[34rem] text-muted-foreground text-xs">
            JPEG, PNG or WebP. Large photos are made smaller before they're sent, and location and camera
            details are removed.
          </p>
        </div>
      )}
      <p id={`${id}-status`} aria-live="polite" className="text-muted-foreground text-xs empty:hidden">
        {status}
      </p>
      {problem || fieldErrors.length > 0 ? (
        <p role="alert" className="flex items-start gap-1.5 font-medium text-destructive text-sm">
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            {problem ? withStorageLink(problem) : fieldErrors.map(plainError).join(" ")}
            {problem ? " The rest of the form is unchanged; you can still save it." : null}
          </span>
        </p>
      ) : null}
      {/* A refusal at the limit already says it in the alert above. */}
      {problem && usage?.level === "full" ? null : <StorageNotice usage={usage} />}
    </fieldset>
  );
}

/** The refusal copy names "Settings → Storage": make it the link there. */
function withStorageLink(text: string) {
  const at = text.indexOf("Settings → Storage");
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <Link href={STORAGE_HREF} className="link">
        Settings → Storage
      </Link>
      {text.slice(at + "Settings → Storage".length)}
    </>
  );
}

/**
 * Photo storage notices (spec 07 §5): a quiet line from 80 %, an amber box from 95 %, and the "full"
 * copy at the limit. Nothing below 80 %.
 */
export function StorageNotice({
  usage,
  className,
  inSettings = false,
}: {
  usage: MediaUsageDto | null;
  className?: string;
  /** Shown on Settings → Storage itself: point at the list below instead of linking there. */
  inSettings?: boolean;
}) {
  if (!usage || usage.level === "ok") return null;
  const shown = formatUsage(usage.usedBytes, usage.limitBytes);
  const used = `${shown.used} of ${shown.limit}`;
  const manage = inSettings ? (
    <>the list below</>
  ) : (
    <Link href={STORAGE_HREF} className="link font-medium">
      Settings → Storage
    </Link>
  );
  if (usage.level === "warn") {
    return (
      <p className={cn("text-muted-foreground text-xs", className)}>
        You've used {used} of photo storage. To make room, remove photos you no longer need in {manage}.
      </p>
    );
  }
  return (
    <div
      className={cn(
        "rounded-md border border-pending/40 bg-pending-surface px-3 py-2 text-pending-foreground text-sm",
        className,
      )}
    >
      {usage.level === "full" ? (
        <p>
          {storageFullMessage(usage.limitBytes).replace(" in Settings → Storage.", " in ")}
          {manage}.
        </p>
      ) : (
        <p>
          Your photo storage is almost full: {used} used
          {usage.photosLeft > 0 ? `, room for about ${usage.photosLeft} more` : ""}. Remove photos you no
          longer need in {manage}.
        </p>
      )}
    </div>
  );
}
