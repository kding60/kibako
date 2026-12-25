import type { DetailBlock, DetailSpec } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { cn } from "cn";
import { useId } from "react";
import { BlockRenderer, blockHasContent, stripHasContent } from "./blocks/index.tsx";
import { SignalsBlock } from "./blocks/signals.tsx";
import { areExplained, StatRowBlock } from "./blocks/stat-row.tsx";
import { CoverBand } from "./cover-band.tsx";
import { BadgeField } from "./fields/badge.tsx";
import { PracticeStars } from "./fields/practice.tsx";
import { ReviewDay } from "./fields/review.tsx";
import { FollowAlongScope, FollowAlongToggle } from "./follow-along.tsx";
import type { PatchFieldFn, ViewRecord } from "./types.ts";
import { type CoverFace, subtitleText } from "./utils/card.ts";
import { scalarText, toFiniteNumber } from "./utils/format.ts";

export interface DetailPageRendererProps {
  data: ViewRecord;
  config: DetailSpec;
  /** Saves a ticked task. Without it they can't be ticked. */
  patchField?: PatchFieldFn;
  /** Page-level controls (the bookmark), beside the title or under it where there is no room. */
  toolbar?: React.ReactNode;
  /** The card's avatar, left of the title. Ignored when `cover` is given. */
  leading?: React.ReactNode;
  /** The card's cover: the page opens with it (photo or tint), the title beside or under it. */
  cover?: CoverFace;
  now: Date;
  /** The viewer's IANA zone: "today" for the strip, due dates and the log. */
  timeZone: string;
}

function isNote(block: DetailBlock): boolean {
  return block.type === "markdown" && block.style === "note";
}

/**
 * The record page. Order: the record's face and the toolbar (a cover hero for types whose cards have a cover: the band, then the title on card stock;
 * else the avatar beside the title);
 * the strip (`detail.strip`: compact numbers or "why now" lines); then the two columns, with the
 * sidebar leading (`sidebar_position: "start"`, sticky) or following, optionally under a title; with
 * "top" it is a band above a single column instead.
 * Note blocks in the main column sit in a margin beside it on wide screens.
 */
export function DetailPageRenderer({
  data: record,
  config,
  patchField,
  toolbar,
  leading,
  cover,
  now,
  timeZone,
}: DetailPageRendererProps) {
  const sidebarId = useId();
  const data = record.data;
  const title = scalarText(getField(data, config.header.title)) ?? record.title ?? "Untitled";
  const subtitle = subtitleText(data, config.header.subtitle);
  const badges = (config.header.badges ?? []).map((ref) => ({ ref, value: getField(data, ref) }));
  const hasBadges = badges.some((b) => b.value !== undefined);
  // Blocks with nothing to show for this record are dropped up front, so a column that would be
  // empty collapses instead of leaving a blank half (or a lone divider) on the page.
  const keep = (list: readonly DetailBlock[] | undefined) =>
    (list ?? []).filter((b) => blockHasContent(b, data));
  const strip = (config.strip ?? []).filter((b) => stripHasContent(b, data, { now, timeZone }));
  const main = keep(config.main);
  const sidebar = keep(config.sidebar);
  const onTop = config.sidebar_position === "top";
  const twoColumn = !onTop && main.length > 0 && sidebar.length > 0;
  const leads = config.sidebar_position === "start";
  // A main column of prose only (markdown, ruled lists) is capped at the reading measure (62ch of
  // body text, ~34rem): the grid gives it exactly that and the sidebar takes the rest, so there is
  // no dead band before the divider on wide screens and the text is not squeezed at lg.
  const proseMain = main.every((b) => b.type === "markdown" || b.type === "list");
  const followLabel =
    config.follow_along && main.some((b) => b.type === "numbered_steps")
      ? config.follow_along.label
      : undefined;
  const mainNotes = main.filter(isNote);
  const mainRest = main.filter((b) => !isNote(b));
  const notesInMargin = twoColumn && leads && mainNotes.length > 0 && mainRest.length > 0;
  const blocks = (list: readonly DetailBlock[], level?: 2 | 3) =>
    list.map((block, i) => (
      <BlockRenderer
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks are positional config
        key={`${block.type}-${i}`}
        block={block}
        data={data}
        patchField={patchField}
        now={now}
        timeZone={timeZone}
        level={level}
      />
    ));

  const chips = hasBadges ? (
    <div className="mt-4 flex flex-wrap gap-1.5">
      {badges.map((b) => (
        <BadgeField key={b.ref} value={b.value} />
      ))}
    </div>
  ) : null;

  const heading = (title: React.ReactNode) =>
    toolbar ? (
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_11rem]">{title}</div>
        <div className="flex shrink-0 flex-wrap items-center gap-1 pt-1 empty:hidden max-sm:-ml-2">
          {toolbar}
        </div>
      </div>
    ) : (
      title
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
              block.type === "stat_row" && areExplained(block.stats) && "w-full",
              i > 0 &&
                block.type === "stat_row" &&
                !areExplained(block.stats) &&
                "@min-[40rem]:border-rule @min-[40rem]:border-l @min-[40rem]:pl-10",
            )}
          >
            {block.type === "stat_row" ? (
              <StatRowBlock block={block} data={data} />
            ) : block.type === "practice" ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span aria-hidden className="text-muted-foreground text-sm">
                  {block.label}
                </span>
                <PracticeStars
                  spec={block}
                  data={data}
                  save={patchField && ((value) => patchField(block.field, value))}
                  size="page"
                />
                {block.review ? (
                  <ReviewDay
                    spec={block.review}
                    rating={(toFiniteNumber(getField(data, block.field)) ?? 0) / block.max}
                    data={data}
                    save={patchField && ((task, index) => patchField(block.review?.field ?? "", task, index))}
                    now={now}
                    timeZone={timeZone}
                  />
                ) : null}
              </div>
            ) : (
              <SignalsBlock block={block} data={data} now={now} timeZone={timeZone} />
            )}
          </div>
        ))}
        {followLabel ? (
          <div className="@min-[40rem]:ml-auto">
            <FollowAlongToggle label={followLabel} />
          </div>
        ) : null}
      </div>
    ) : null;

  const coverSubtitle =
    cover && subtitle && (cover.tall || subtitle.toLowerCase() !== cover.label?.toLowerCase()) ? (
      <p className="t-lead mt-2 first-letter:uppercase">{subtitle}</p>
    ) : null;
  const face = cover ? (
    // From md the 3:2 photo sits beside the title and chips, like a cookbook spread. The numbers strip
    // spans both until lg, where the title column is wide enough to hold it at the photo's foot. On
    // phones everything stacks, capped so a landscape phone still shows the title. A tall cover stands beside
    // the title at every width, with the numbers under the title from md.
    <header
      className={
        cover.tall
          ? "grid grid-cols-[minmax(0,min(7.5rem,32%))_minmax(0,1fr)] gap-x-5 gap-y-5 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-9"
          : "grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 md:gap-y-6 max-md:max-w-[min(100%,75svh)] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]"
      }
    >
      <CoverBand
        face={cover}
        variant="hero"
        className={cn(
          "min-w-0 rounded-xl border border-border shadow-(--shadow-card)",
          cover.tall ? "self-start md:row-span-2" : "md:self-start lg:row-span-2",
        )}
      />
      <div className="min-w-0 md:pt-1">
        {heading(
          <h1
            className={cn(
              "t-page max-w-[22ch] break-words md:text-[clamp(1.875rem,1.4rem+1.2cqi,3rem)]",
              // The line height last: a size after it would take it away.
              cover.tall ? "text-[clamp(1.375rem,7cqi,1.75rem)]" : "text-[clamp(2.25rem,5cqi,3.5rem)]",
              "leading-[1.05]",
            )}
          >
            {title}
          </h1>,
        )}
        {coverSubtitle}
        {chips}
      </div>
      {strip.length > 0 || followLabel ? (
        <div
          className={cn(
            "min-w-0",
            cover.tall
              ? "col-span-2 md:col-span-1 md:col-start-2"
              : "md:col-span-2 lg:col-span-1 lg:col-start-2 lg:self-end",
          )}
        >
          {stripBand(true)}
        </div>
      ) : null}
    </header>
  ) : (
    <header className={"flex min-w-0 items-center gap-4 sm:gap-6"}>
      {leading ? <div className="shrink-0">{leading}</div> : null}
      <div className="min-w-0 flex-1">
        {heading(
          <>
            <h1 className="t-page break-words">{title}</h1>
            {subtitle ? <p className="t-lead mt-1.5 first-letter:uppercase">{subtitle}</p> : null}
          </>,
        )}
        {chips}
      </div>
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
    <aside aria-labelledby={sidebarId} className="min-w-0">
      <h2 id={sidebarId} className="t-section mb-4">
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
            "lg:sticky lg:top-6 lg:-ml-2 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:border-rule lg:border-r lg:pr-8 lg:pb-2 lg:pl-2"
          : "lg:border-rule lg:border-l lg:pl-10",
      )}
    >
      {blocks(sidebar)}
    </aside>
  );

  // Short facts side by side under the title; the main column below has the page to itself.
  const topBand =
    onTop && main.length > 0 && sidebar.length > 0 ? (
      <aside
        aria-label={config.sidebar_title ?? "At a glance"}
        className="mt-6 columns-[17rem] gap-x-10 border-rule border-b has-[>:only-child]:columns-auto *:break-inside-avoid *:pb-6"
      >
        {blocks(sidebar, 3)}
      </aside>
    ) : null;

  const body = (
    <article className="min-w-0">
      {face}
      {pageStrip}
      {topBand}
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10",
          pageStrip || cover?.photo ? "mt-9" : "mt-10",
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
    </article>
  );

  return followLabel ? <FollowAlongScope>{body}</FollowAlongScope> : body;
}
