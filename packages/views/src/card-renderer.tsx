import type { CardSpec } from "@core/vault/view";
import { getField, isArchived } from "@core/vault/view";
import { cn } from "cn";
import { memo } from "react";
import { ArchivedMark } from "./archived-mark.tsx";
import { CoverBand } from "./cover-band.tsx";
import { ElementList, ElementRenderer } from "./elements.tsx";
import type { ViewActions, ViewRecord } from "./types.ts";
import { coverFace, subtitleParts } from "./utils/card.ts";
import { scalarText } from "./utils/format.ts";

export interface CardRendererProps {
  data: ViewRecord;
  config: CardSpec;
  actions: ViewActions;
  now: Date;
  timeZone: string;
  /** Heading level of the card title: h3 under a section's h2. */
  titleAs?: "h2" | "h3";
  /** Load the cover photo now rather than lazily (cards in the first row, above the fold). */
  eagerCover?: boolean;
  /** Fetch the cover photo first (the first card: likely the page's largest paint). */
  priorityCover?: boolean;
}

/** CardSpec → card. Drawn again only when its note, its type or the day changes: a page can hold thousands. */
export const CardRenderer = memo(function CardRenderer({
  data: record,
  config,
  actions,
  now,
  timeZone,
  titleAs: Title = "h2",
  eagerCover = false,
  priorityCover = false,
}: CardRendererProps) {
  const title = scalarText(getField(record.data, config.header.title)) ?? record.title ?? "Untitled";
  const subtitle = subtitleParts(record.data, config.header.subtitle);
  const separator = typeof config.header.subtitle === "object" ? config.header.subtitle.separator : "";
  const cover = config.cover;
  const href = actions.detailHref(record);
  // A card with a tall cover is a narrow one.
  const side = cover?.tall ? "px-3 group-data-[size=small]/shown:px-2" : "px-4";
  const shared = { record, actions, now, timeZone };

  return (
    <article
      className="kibako-card group/card relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-(--shadow-card) transition-[border-color,box-shadow] focus-within:border-ring hover:border-foreground/25 hover:shadow-(--shadow-card-hover)"
      data-record-id={record.id}
    >
      {cover ? (
        <CoverBand
          face={coverFace(cover, record.data, title)}
          variant="card"
          eager={eagerCover}
          priority={priorityCover}
          className="border-(--cover-ink)/10 border-b"
        >
          {/* The bookmark sits on the cover: a solid card-stock disc with a shadow, so it keeps its
              shape and contrast on any photo as well as on a tint. In dark mode the disc is dark too, so
              its ring is light: the disc keeps its edge on a dark photo. */}
          <div
            className={cn(
              // On a wall of covers only the pressed ones stay; the rest come with the pointer or the focus.
              cover.tall &&
                "transition-opacity [@media(hover:hover)]:not-has-[[aria-pressed=true]]:not-group-hover/card:not-focus-within:opacity-0",
              "absolute top-2 right-2 [&_a]:rounded-full [&_a]:bg-card [&_button]:size-10 [&_button]:justify-center [&_button]:rounded-full [&_button]:bg-card [&_button]:px-0 [&_button]:shadow-(--shadow-card) [&_button]:ring-1 [&_button]:ring-(--scrim)/25 [&_button]:hover:bg-card dark:[&_button]:ring-foreground/40 sm:[&_button]:size-8",
            )}
          >
            <ElementList
              elements={config.header.right}
              record={record}
              actions={actions}
              now={now}
              timeZone={timeZone}
            />
          </div>
        </CoverBand>
      ) : null}
      <header
        className={cn(
          "flex gap-3",
          // Initials stand beside the middle of the words; a bookmark beside the first line of them.
          config.header.left?.length ? "items-center" : "items-start",
          side,
          cover ? "pt-3" : "pt-3.5",
        )}
      >
        <ElementList
          elements={config.header.left}
          record={record}
          actions={actions}
          now={now}
          timeZone={timeZone}
        />
        <div className="min-w-0 flex-1">
          <Title
            className={cn(
              "t-title text-balance break-words",
              cover?.tall && "text-base leading-snug group-data-[size=small]/shown:text-sm",
            )}
          >
            {/* Stretched link: the whole card opens the record; buttons sit above it (z-10). */}
            <a
              href={href}
              className="outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:underline"
            >
              {title}
            </a>
          </Title>
          {subtitle.length > 0 ? (
            // When it does not fit, the leading parts give way and the last one stays whole
            // ("Martin Kleppmann, Adam Wi… · Ink & Switch", "VP Eng… at Acme Robotics").
            <p className="mt-0.5 flex min-w-0 text-muted-foreground text-sm">
              {/* The separator's leading space ends the first span (a line-end space takes no width), so
                      the text still reads "VP Engineering at Acme" while a truncated part's ellipsis is not
                      followed by a doubled gap; the padding stands in for that space. */}
              <span className="min-w-0 truncate first-letter:uppercase">
                {subtitle.length > 1
                  ? `${subtitle.slice(0, -1).join(separator)}${leadingSpace(separator)}`
                  : subtitle[0]}
              </span>
              {subtitle.length > 1 ? (
                <span
                  className={cn(
                    "max-w-[60%] shrink-0 truncate whitespace-pre",
                    leadingSpace(separator) && "pl-[0.25em]",
                  )}
                >
                  {`${separator.trimStart()}${subtitle.at(-1)}`}
                </span>
              ) : null}
            </p>
          ) : null}
          <ArchivedMark record={record} className="mt-1" />
        </div>
        {cover ? null : (
          <ElementList
            elements={config.header.right}
            record={record}
            actions={actions}
            now={now}
            timeZone={timeZone}
            className="-mt-0.5 -mr-1.5 shrink-0"
          />
        )}
      </header>
      {config.body.length > 0 ? (
        <div className={cn("flex flex-1 flex-col gap-2.5 pt-2.5 pb-3.5 empty:pt-0", side)}>
          {config.body.map((el, i) =>
            // What was put away asks for nothing any more.
            el.type === "signal" && isArchived(record) ? null : (
              // biome-ignore lint/suspicious/noArrayIndexKey: positional config
              <ElementRenderer key={i} element={el} {...shared} />
            ),
          )}
        </div>
      ) : (
        <div className="pb-3.5" />
      )}
    </article>
  );
});

/** The whitespace a separator starts with (" · " → " "). */
function leadingSpace(separator: string): string {
  return /^\s*/.exec(separator)?.[0] ?? "";
}
