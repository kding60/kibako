import type { CardSpec } from "@core/domain";
import { getField } from "@core/domain/client";
import { cn } from "@/lib/utils";
import { capitalizesSubtitle, coverFace, subtitleParts } from "@/lib/view-utils/card";
import { scalarText } from "@/lib/view-utils/format";
import { CatalogueCover } from "./catalogue-cover";
import { CoverBand } from "./cover-band";
import { ElementList, ElementRenderer } from "./elements";
import { defaultDetailHref, type ViewActions, type ViewRecord } from "./types";

export interface CardRendererProps {
  data: ViewRecord;
  config: CardSpec;
  actions?: ViewActions;
  now?: Date;
  /** The viewer's IANA zone: "today" for the signal line. UTC when missing. */
  timeZone?: string;
  className?: string;
  /** Heading level of the card title: h2 in a collection grid, h3 under a board column's h2. */
  titleAs?: "h2" | "h3";
  /** Load the cover photo now rather than lazily (cards in the first row, above the fold). */
  eagerCover?: boolean;
  /** Fetch the cover photo first (the first card: likely the page's largest paint). */
  priorityCover?: boolean;
}

/**
 * CardSpec → card. No hooks and no client-only APIs: renders in RSC, in client trees, and with
 * `renderToStaticMarkup` (MCP Apps preview, M5). Without `actions.onAction` the non-link buttons are
 * disabled; open_detail / open_url are plain links.
 */
export function CardRenderer({
  data: record,
  config,
  actions,
  now,
  timeZone,
  className,
  titleAs: Title = "h2",
  eagerCover = false,
  priorityCover = false,
}: CardRendererProps) {
  const title = scalarText(getField(record.data, config.header.title)) ?? record.title ?? "Untitled";
  const subtitle = subtitleParts(record.data, config.header.subtitle);
  const separator = typeof config.header.subtitle === "object" ? config.header.subtitle.separator : "";
  const cover = config.cover;
  // A photo band (recipes) and a catalogue cover never share a card: the band wins.
  const catalogue = cover ? undefined : record.coverImage;
  const href = (actions?.detailHref ?? defaultDetailHref)(record);
  const shared = { record, actions, now, timeZone };
  const hasFooter = (config.footer?.left?.length ?? 0) + (config.footer?.right?.length ?? 0) > 0;

  return (
    <article
      className={cn(
        "group/card relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-(--shadow-card) transition-[border-color,box-shadow] focus-within:border-ring hover:border-foreground/25 hover:shadow-(--shadow-card-hover)",
        className,
      )}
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
          <div className="absolute top-2 right-2 [&_a]:rounded-full [&_a]:bg-card [&_button]:size-10 [&_button]:justify-center [&_button]:rounded-full [&_button]:bg-card [&_button]:px-0 [&_button]:shadow-(--shadow-card) [&_button]:ring-1 [&_button]:ring-(--scrim)/25 [&_button]:hover:bg-card dark:[&_button]:ring-foreground/40 sm:[&_button]:size-8">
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
      {/* A catalogue cover (a book's or show's) sits beside the title and text, like a spine label. */}
      <div className={cn("flex flex-1", catalogue && "gap-1 pr-4")}>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className={cn("flex items-center gap-3 px-4", cover ? "pt-3" : "pt-3.5")}>
            <ElementList
              elements={config.header.left}
              record={record}
              actions={actions}
              now={now}
              timeZone={timeZone}
            />
            <div className="min-w-0 flex-1">
              <Title className="t-title text-balance">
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
                  <span
                    className={cn(
                      "min-w-0 truncate",
                      capitalizesSubtitle(config.header.subtitle) && "first-letter:uppercase",
                    )}
                  >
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
            <div className="flex flex-1 flex-col gap-2.5 px-4 pt-2.5 pb-3.5">
              {config.body.map((el, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: positional config
                <ElementRenderer key={i} element={el} {...shared} />
              ))}
            </div>
          ) : (
            <div className="pb-3.5" />
          )}
        </div>
        {catalogue ? (
          <CatalogueCover src={catalogue} eager={eagerCover} className="mt-3.5 mb-3.5 w-16 self-start" />
        ) : null}
      </div>
      {hasFooter ? (
        <footer className="mt-auto flex items-center justify-between gap-2 border-border border-t border-dashed px-4 py-1.5">
          <ElementList
            elements={config.footer?.left}
            record={record}
            actions={actions}
            now={now}
            timeZone={timeZone}
          />
          <ElementList
            elements={config.footer?.right}
            record={record}
            actions={actions}
            now={now}
            timeZone={timeZone}
            className="-mr-2 ml-auto"
          />
        </footer>
      ) : null}
    </article>
  );
}

/** The whitespace a separator starts with (" · " → " "). */
function leadingSpace(separator: string): string {
  return /^\s*/.exec(separator)?.[0] ?? "";
}
