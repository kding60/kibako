import { Suspense, useEffect, useState } from "react";
import { CardsView } from "@/components/views/cards-view";
import { DetailPageRenderer } from "@/components/views/detail-page-renderer";
import { RecordMark } from "@/components/views/record-mark";
import { coverFace } from "@/lib/view-utils/card";
import type { SiteCollection, SitePage } from "./model.ts";
import { MarkdownField } from "./shims/markdown.tsx";
import { setMediaBase } from "./shims/media-urls.ts";

const actions = { detailHref: (record: { id: string }) => record.id };

/** The build's time first, so the browser's first drawing matches the file; then the reader's own. */
function useNow(built: string): { now: Date; timeZone: string } {
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  return live
    ? { now: new Date(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    : { now: new Date(built), timeZone: "UTC" };
}

function Cards({ collection, built }: { collection: SiteCollection; built: string }) {
  const time = useNow(built);
  return <CardsView records={collection.records} config={collection.cards} actions={actions} {...time} />;
}

function Note({ page }: { page: Extract<SitePage, { kind: "note" }> }) {
  const time = useNow(page.built);
  const { record, cards, up } = page;
  return (
    <div className="mx-auto max-w-[70rem]">
      <DetailPageRenderer
        data={record}
        config={page.detail}
        cover={cards?.cover ? coverFace(cards.cover, record.data, record.title) : undefined}
        leading={
          cards?.header.left?.some((e) => e.type === "avatar") ? (
            <RecordMark cards={cards} record={record} size="xl" />
          ) : undefined
        }
        meta={
          <a href={up.href} className="link">
            {up.name}
          </a>
        }
        {...time}
      />
    </div>
  );
}

function Body({ page }: { page: SitePage }) {
  if (page.kind === "note") return <Note page={page} />;
  if (page.kind === "collection")
    return (
      <>
        <h1 className="t-page mb-6">{page.collection.name}</h1>
        <Cards collection={page.collection} built={page.built} />
      </>
    );
  return (
    <>
      <h1 className="t-page">{page.title}</h1>
      <MarkdownField value={page.intro} className="mt-3 max-w-prose" />
      {page.collections.map((c) => (
        <section key={c.href} className="mt-10">
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <h2 className="t-section">{c.name}</h2>
            {c.total > c.records.length ? (
              <a href={c.href} className="link text-sm">
                All {c.total}
              </a>
            ) : null}
          </div>
          <Cards collection={c} built={page.built} />
        </section>
      ))}
    </>
  );
}

export function Site({ page }: { page: SitePage }) {
  setMediaBase(page.base);
  return (
    <div className="kibako">
      <a href="#content" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="mx-auto flex max-w-[74rem] flex-wrap items-baseline gap-x-6 gap-y-1 px-4 pt-6 sm:px-8">
        <a href={page.base} className="font-heading text-lg">
          {page.title}
        </a>
        <nav aria-label="Collections" className="flex flex-wrap gap-x-4 text-sm">
          {page.menu.map((m) => (
            <a key={m.href} href={m.href} className="link">
              {m.name}
            </a>
          ))}
        </nav>
      </header>
      <main id="content" className="mx-auto max-w-[74rem] px-4 py-8 sm:px-8">
        <Suspense fallback={null}>
          <Body page={page} />
        </Suspense>
      </main>
    </div>
  );
}
