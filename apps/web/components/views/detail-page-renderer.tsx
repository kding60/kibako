import { type DetailBlock, type DetailSpec, getField, type LinkPreviewView } from "@core/domain";
import { cn } from "@/lib/utils";
import { type CoverFace, capitalizesSubtitle, creditSite, subtitleText } from "@/lib/view-utils/card";
import { scalarText } from "@/lib/view-utils/format";
import type { Signal } from "@/lib/view-utils/signals";
import { BlockRenderer, blockHasContent } from "./blocks";
import { linkPreviewState } from "./blocks/link-preview";
import { LinkPreviewPoller } from "./blocks/link-preview-controls";
import { CoverBand } from "./cover-band";
import { SIGNAL_TONE } from "./elements";
import { BadgeField } from "./fields/badge";
import { FollowAlongScope, FollowAlongToggle } from "./follow-along";
import { ViewIcon } from "./icons";
import type { DetailActions, ViewRecord } from "./types";

export interface DetailPageRendererProps {
  data: ViewRecord;
  config: DetailSpec;
  actions?: DetailActions;
  /** Header slot for page-level controls (Edit, Undo, …). */
  toolbar?: React.ReactNode;
  /** The way back to the collection, above the title (a breadcrumb link to the pack). */
  meta?: React.ReactNode;
  /** Closing line under the blocks (who last changed the record, and when). */
  footer?: React.ReactNode;
  /** Links between records ("Connected"), above the footer. */
  connections?: React.ReactNode;
  /** Visual anchor left of the title (e.g. the card's avatar). Ignored when `cover` is given. */
  leading?: React.ReactNode;
  /** The card's cover: the page opens with it as a hero band (photo or tint), the title under it. */
  cover?: CoverFace;
  /** The card's "why now" lines, under the title (only when the strip has no signals of its own). */
  signals?: Signal[];
  /** Offered by an empty or one-entry timeline (e.g. "Log a catch-up", which opens the edit form). */
  addEntry?: React.ReactNode;
  now?: Date;
  /** The viewer's IANA zone: "today" for the strip, follow-up due dates and the timeline. */
  timeZone?: string;
  /** The stored preview of the record's source link (spec 08), for a `link_preview` block. */
  linkPreview?: LinkPreviewView | null;
  /** A catalogue cover (a book's or show's), shown at the end of the title header. */
  headerCover?: React.ReactNode;
}

function isNote(block: DetailBlock): boolean {
  return block.type === "markdown" && block.style === "note";
}

/**
 * The record page (redesign pass, 2026-12-07). Order: the way back and the toolbar; the record's
 * face (a cover hero for packs whose cards have a cover: the band, then the title on card stock;
 * else the avatar beside the title);
 * the strip (`detail.strip`: compact numbers or "why now" lines); then the two columns, with the
 * sidebar leading (`sidebar_position: "start"`, sticky) or following, optionally under a title.
 * Note blocks in the main column sit in a margin beside it on wide screens. Server-renderable; the
 * checklist, the steps and the follow-along toggle are client islands.
 */
export function DetailPageRenderer({
  data: record,
  config,
  actions,
  toolbar,
  meta,
  leading,
  cover,
  signals = [],
  addEntry,
  footer,
  now,
  timeZone,
  linkPreview,
  headerCover,
  connections,
}: DetailPageRendererProps) {
  const data = record.data;
  const title = scalarText(getField(data, config.header.title)) ?? record.title ?? "Untitled";
  const subtitle = subtitleText(data, config.header.subtitle);
  const capitalize = capitalizesSubtitle(config.header.subtitle);
  const badges = (config.header.badges ?? []).map((ref) => ({ ref, value: getField(data, ref) }));
  const hasBadges = badges.some((b) => b.value !== undefined);
  const context = { createdAt: record.createdAt, now, timeZone };
  // Blocks with nothing to show for this record are dropped up front, so a column that would be
  // empty collapses instead of leaving a blank half (or a lone divider) on the page.
  const keep = (list: readonly DetailBlock[] | undefined) =>
    (list ?? []).filter((b) => blockHasContent(b, data, context));
  const strip = keep(config.strip);
  const main = keep(config.main);
  const sidebar = config.layout === "two_column" ? keep(config.sidebar) : [];
  const twoColumn = main.length > 0 && sidebar.length > 0;
  const leads = config.sidebar_position === "start";
  // A main column of prose only (markdown, ruled lists) is capped at the reading measure (62ch of
  // body text, ~34rem): the grid gives it exactly that and the sidebar takes the rest, so there is
  // no dead band before the divider on wide screens and the text is not squeezed at lg.
  const proseMain = main.every((b) => b.type === "markdown" || b.type === "list");
  const followLabel =
    config.follow_along && main.some((b) => b.type === "numbered_steps")
      ? config.follow_along.label
      : undefined;
  // The strip's own "why now" lines replace the card's under the title.
  const headerSignals = strip.some((b) => b.type === "signals") ? [] : signals;
  const mainNotes = main.filter(isNote);
  const mainRest = main.filter((b) => !isNote(b));
  const notesInMargin = twoColumn && leads && mainNotes.length > 0 && mainRest.length > 0;
  // A leading sidebar stacks above the main column until it becomes a column (lg). A source link is
  // reference, not something to read before cooking: there it moves to the end of the page, just
  // above the footer, and returns to the sidebar from lg (spec 08 §6, 2026-12-08 review).
  // One poller per page while a link preview is being fetched (the block itself may render twice).
  const previewWaiting = [...main, ...sidebar].some(
    (b) =>
      b.type === "link_preview" &&
      linkPreviewState(b, data, linkPreview, now, record.updatedAt)?.waiting === true,
  );
  const trailing =
    twoColumn && leads && !config.sidebar_title ? sidebar.filter((b) => b.type === "link_preview") : [];

  const blocks = (list: readonly DetailBlock[], level?: 2 | 3, inStrip?: boolean) =>
    list.map((block, i) => (
      <BlockRenderer
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks are positional config
        key={`${block.type}-${i}`}
        block={block}
        data={data}
        patchField={actions?.patchField}
        now={now}
        timeZone={timeZone}
        createdAt={record.createdAt}
        addEntry={addEntry}
        level={level}
        inStrip={inStrip}
        linkPreview={linkPreview}
        refreshPreview={actions?.refreshPreview}
        updatedAt={record.updatedAt}
      />
    ));

  const chips =
    hasBadges || headerSignals.length > 0 ? (
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        {hasBadges ? (
          <div className="flex flex-wrap gap-1.5">
            {badges.map((b) => (
              <BadgeField key={b.ref} value={b.value} />
            ))}
          </div>
        ) : null}
        {headerSignals.map((s) => (
          <p key={s.text} className={cn("flex items-center gap-1.5 font-medium", SIGNAL_TONE[s.tone])}>
            <ViewIcon name={s.icon} className="size-3.5 shrink-0" />
            <span className="first-letter:uppercase" suppressHydrationWarning>
              {s.text}
            </span>
          </p>
        ))}
      </div>
    ) : null;

  const topRow = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      {meta ? (
        <nav aria-label="Breadcrumb" className="min-w-0 text-muted-foreground text-sm">
          {meta}
        </nav>
      ) : (
        <span />
      )}
      {toolbar ? <div className="flex flex-wrap items-center gap-1 max-sm:-ml-2">{toolbar}</div> : null}
    </div>
  );

  const stripBand = (inHeader: boolean) =>
    strip.length > 0 || followLabel ? (
      <div
        className={cn(
          // A container: the divider between the stat groups and the toggle's push to the end only
          // apply when the strip has room for one line (not in the title column beside a photo).
          "@container flex flex-wrap items-center gap-x-10 gap-y-5 border-rule border-b py-5",
          inHeader ? "mt-0 border-t md:mt-1" : !cover ? "mt-7 border-t" : "mt-0 border-x-0",
        )}
      >
        {strip.map((block, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks are positional config
            key={i}
            className={cn(
              "min-w-0",
              i > 0 &&
                block.type === "stat_row" &&
                "@min-[40rem]:border-rule @min-[40rem]:border-l @min-[40rem]:pl-10",
            )}
          >
            {blocks([block], undefined, true)}
          </div>
        ))}
        {followLabel ? (
          <div className="@min-[40rem]:ml-auto">
            <FollowAlongToggle label={followLabel} />
          </div>
        ) : null}
      </div>
    ) : null;

  const photo = cover?.photo;
  const credit = photo?.credit;
  const site = credit ? creditSite(credit.source_url) : undefined;
  const creditLine = credit ? (
    // CC BY needs attribution; public-domain photos are credited too. A quiet caption under the
    // photo, linked to the photo's page, which states the licence.
    <figcaption className="mt-2 text-muted-foreground text-xs">
      <a
        href={credit.source_url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="rounded-sm underline decoration-foreground/25 underline-offset-2 outline-none transition-colors hover:text-foreground hover:decoration-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {photo?.origin === "source_link" ? (
          // Spec 08: a photo the server took from the recipe's own link.
          `Photo from ${credit.author}`
        ) : (
          <>
            Photo: {credit.author}
            {credit.license ? `, ${credit.license}` : ""}
            {site ? `, via ${site}` : ""}
          </>
        )}
      </a>
    </figcaption>
  ) : null;
  const coverSubtitle =
    cover && subtitle && subtitle.toLowerCase() !== cover.label?.toLowerCase() ? (
      <p className={cn("t-lead mt-2", capitalize && "first-letter:uppercase")}>{subtitle}</p>
    ) : null;
  const face = cover ? (
    // A recipe's cover slot (photo-first covers, 2026-12-07 round 2; breakpoints rounds 3-4): the
    // photo is shown whole at its own 3:2, never as a strip, with its credit as a caption (only
    // when it has one). Without a photo (2026-12-08) the identical slot holds the tint, the dish
    // icon and the cuisine label, so the page has the same shape either way. From md
    // it sits beside the title and chips, like a cookbook spread (1.1 : 1, 1.2 : 1 from xl). The
    // numbers strip spans the header under both until xl, where the title column is wide enough
    // to hold it on one line at the photo's foot. On phones everything stacks in one column,
    // capped so a landscape phone still shows the title. One DOM order: photo, title, strip.
    <header className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 md:gap-y-6 max-md:max-w-[min(100%,75svh)] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
      <CoverBand
        face={cover}
        variant="hero"
        className="rounded-xl border border-border shadow-(--shadow-card)"
        figureClassName="min-w-0 md:self-start xl:row-span-2"
        caption={creditLine}
      />
      <div className="min-w-0 md:pt-1">
        <h1 className="t-page max-w-[22ch] break-words text-[clamp(2.25rem,5vw,3.5rem)] leading-[1.05] md:text-[clamp(1.875rem,1.4rem+1.2vw,3rem)]">
          {title}
        </h1>
        {coverSubtitle}
        {chips}
      </div>
      {strip.length > 0 || followLabel ? (
        <div className="min-w-0 md:col-span-2 xl:col-span-1 xl:col-start-2 xl:self-end">
          {stripBand(true)}
        </div>
      ) : null}
    </header>
  ) : (
    <header className={cn("flex min-w-0 gap-4 sm:gap-6", headerCover ? "items-start" : "items-center")}>
      {leading ? <div className="shrink-0">{leading}</div> : null}
      <div className="min-w-0 flex-1">
        <h1 className="t-page break-words">{title}</h1>
        {subtitle ? (
          <p className={cn("t-lead mt-1.5", capitalize && "first-letter:uppercase")}>{subtitle}</p>
        ) : null}
        {chips}
      </div>
      {headerCover}
    </header>
  );
  const pageStrip = cover ? null : stripBand(false);

  const mainColumn =
    main.length > 0 ? (
      notesInMargin ? (
        <div className="grid min-w-0 gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_minmax(13rem,15rem)]">
          <div className="flex min-w-0 flex-col gap-10">{blocks(mainRest)}</div>
          <div className="flex min-w-0 flex-col gap-6 xl:pt-12">{blocks(mainNotes)}</div>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-10">{blocks(main)}</div>
      )
    ) : null;

  const side = config.sidebar_title ? (
    <aside aria-labelledby="sidebar-title" className="min-w-0">
      <h2 id="sidebar-title" className="t-section mb-4">
        {config.sidebar_title}
      </h2>
      <div className="flex flex-col gap-6 rounded-xl bg-foreground/[0.035] p-5 sm:p-6">
        {blocks(sidebar, 3)}
      </div>
    </aside>
  ) : (
    <aside
      className={cn(
        "flex min-w-0 flex-col gap-8",
        leads
          ? // Leads and stays in view while the method scrolls (when it fits the screen).
            "lg:sticky lg:top-6 lg:-ml-2 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:border-rule lg:border-r lg:pt-0.5 lg:pr-8 lg:pb-2 lg:pl-2"
          : "lg:border-rule lg:border-l lg:pl-10",
      )}
    >
      {blocks(trailing.length > 0 ? sidebar.filter((b) => b.type !== "link_preview") : sidebar)}
      {trailing.length > 0 ? (
        <div data-placement="sidebar" className="flex flex-col gap-8 max-lg:hidden">
          {blocks(trailing)}
        </div>
      ) : null}
    </aside>
  );

  const body = (
    <article className="min-w-0">
      {topRow}
      {face}
      {pageStrip}
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10",
          pageStrip || photo ? "mt-9" : "mt-10",
          twoColumn &&
            (leads
              ? "lg:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]"
              : proseMain
                ? "lg:grid-cols-[minmax(0,34rem)_minmax(16rem,1fr)]"
                : "lg:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)]"),
        )}
      >
        {twoColumn ? (
          leads ? (
            <>
              {side}
              {mainColumn}
            </>
          ) : (
            <>
              {mainColumn}
              {side}
            </>
          )
        ) : main.length > 0 ? (
          mainColumn
        ) : sidebar.length > 0 ? (
          // Only the side facts exist: they become the page body, at a readable width.
          <div className="flex min-w-0 max-w-[30rem] flex-col gap-8">{blocks(sidebar)}</div>
        ) : (
          <p className="text-muted-foreground">Nothing else is saved here yet.</p>
        )}
      </div>
      {trailing.length > 0 ? (
        <div data-placement="end" className="mt-12 flex flex-col gap-8 lg:hidden">
          {blocks(trailing)}
        </div>
      ) : null}
      {connections}
      {previewWaiting ? <LinkPreviewPoller active /> : null}
      {footer ? (
        <footer className="mt-12 border-rule border-t pt-4 text-muted-foreground text-xs">{footer}</footer>
      ) : null}
    </article>
  );

  return followLabel ? <FollowAlongScope>{body}</FollowAlongScope> : body;
}
