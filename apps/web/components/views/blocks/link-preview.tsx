import { type DetailBlock, getField, type LinkPreviewView, normalizePreviewUrl } from "@core/domain";
import { ExternalLinkIcon, ImageOffIcon } from "lucide-react";
import Link from "next/link";
import { SAFE_LINK_REL, safeHref } from "@/lib/view-utils/links";
import { BlockFrame } from "./block-frame";
import { LinkPreviewControls, type RefreshPreviewFn } from "./link-preview-controls";

type LinkPreviewBlockConfig = Extract<DetailBlock, { type: "link_preview" }>;

/** A save this recent may still have its background fetch running (spec 08 §6). */
const JUST_SAVED_MS = 20_000;

export interface LinkPreviewBlockProps {
  block: LinkPreviewBlockConfig;
  data: Record<string, unknown>;
  /** The stored preview for the record's current link (null / undefined: none; the page never fetches). */
  preview?: LinkPreviewView | null;
  refresh?: RefreshPreviewFn;
  level?: 2 | 3;
  now?: Date;
  timeZone?: string;
  /** When the record was last written (to expect a background fetch right after a save). */
  updatedAt?: Date | string;
}

function pathOf(href: string): string {
  try {
    const u = new URL(href);
    const path = `${u.pathname === "/" ? "" : u.pathname}${u.search}`;
    return path.length > 60 ? `${path.slice(0, 59)}…` : path;
  } catch {
    return "";
  }
}

function hostOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, "");
  } catch {
    return href;
  }
}

/**
 * The block's link, the stored preview that belongs to it (this exact link only), and whether a
 * background fetch is probably running (pending, or a save moments ago with no row yet). Shared by
 * the block (its text) and the detail renderer (its one poller).
 */
export function linkPreviewState(
  block: LinkPreviewBlockConfig,
  data: Record<string, unknown>,
  preview: LinkPreviewView | null | undefined,
  now?: Date,
  updatedAt?: Date | string,
): { href: string; view: LinkPreviewView | null; waiting: boolean } | null {
  const href = safeHref(getField(data, block.field));
  if (!href || href.startsWith("mailto:")) return null;
  const view = preview && preview.url === normalizePreviewUrl(href) ? preview : null;
  const nowMs = (now ?? new Date()).getTime();
  const justSaved =
    updatedAt !== undefined &&
    nowMs - new Date(updatedAt).getTime() < JUST_SAVED_MS &&
    nowMs >= new Date(updatedAt).getTime();
  const waiting =
    view?.refreshable === true && (view.status === "pending" || (view.status === "none" && justSaved));
  return { href, view, waiting };
}

/**
 * The record's source link (spec 08 §6): a card-stock preview (site, title, a clamped description)
 * when one is stored, else a tidy plain link. No thumbnail: on the record page the photo from the
 * link is already the big photo above (the view still carries `thumbnailMediaId` for other
 * surfaces). Preview text is untrusted and only ever rendered as text. Opens in a new tab.
 */
export function LinkPreviewBlock({
  block,
  data,
  preview,
  refresh,
  level,
  now,
  timeZone,
  updatedAt,
}: LinkPreviewBlockProps) {
  const state = linkPreviewState(block, data, preview, now, updatedAt);
  if (!state) return null;
  const { href, view, waiting } = state;
  const full = view?.status === "ready" && (view.title || view.description);
  const site = view?.siteName ?? hostOf(href);
  const fetchedLabel =
    full && view?.fetchedAt
      ? new Intl.DateTimeFormat("en-US", {
          month: "short",
          day: "numeric",
          timeZone: timeZone ?? "UTC",
        }).format(new Date(view.fetchedAt))
      : undefined;

  return (
    <BlockFrame level={level} title={block.title}>
      {full && view ? (
        <a
          href={href}
          target="_blank"
          rel={SAFE_LINK_REL}
          className="group/preview flex rounded-lg border border-border bg-card p-3.5 text-card-foreground shadow-(--shadow-card) outline-none transition-[border-color,box-shadow] hover:border-foreground/25 hover:shadow-(--shadow-card-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
              <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{site}</span>
            </span>
            {view.title ? (
              <span className="mt-1 line-clamp-2 font-heading font-medium text-[1.0625rem] leading-snug [overflow-wrap:anywhere] group-hover/preview:underline group-hover/preview:decoration-foreground/30 group-hover/preview:underline-offset-2">
                {view.title}
              </span>
            ) : null}
            {view.description ? (
              <span className="mt-1 line-clamp-3 text-muted-foreground text-sm [overflow-wrap:anywhere]">
                {view.description}
              </span>
            ) : null}
            <span className="sr-only"> (opens in a new tab)</span>
          </span>
        </a>
      ) : (
        <a
          href={href}
          title={href}
          target="_blank"
          rel={SAFE_LINK_REL}
          className="-mx-1 inline-flex min-h-10 max-w-full items-center gap-2 rounded-sm px-1 outline-none focus-visible:outline-2 focus-visible:outline-ring sm:min-h-8"
        >
          <ExternalLinkIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">
            <span className="text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary">
              {hostOf(href)}
            </span>
            <span className="text-muted-foreground">{pathOf(href)}</span>
          </span>
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      {view?.photoNote === "quota_full" ? (
        <p className="mt-2 flex items-start gap-1.5 text-muted-foreground text-xs">
          <ImageOffIcon aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>
            Its photo wasn't added: your photo storage is full.{" "}
            <Link
              href="/settings#storage"
              className="rounded-sm text-primary underline decoration-primary/30 underline-offset-2 outline-none hover:decoration-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              Settings → Storage
            </Link>
          </span>
        </p>
      ) : null}
      {view ? (
        <LinkPreviewControls
          refresh={view.refreshable ? refresh : undefined}
          fetchedLabel={fetchedLabel}
          waiting={waiting}
        />
      ) : null}
    </BlockFrame>
  );
}
