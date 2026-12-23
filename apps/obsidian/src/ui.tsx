// What a pane or a Bases view draws: the shared Kibako views around notes from the vault.
import type { Problem, VaultType } from "@core/vault";
import { type App, Keymap, Notice, type PaneType } from "obsidian";
import { type MouseEvent, type ReactNode, Suspense } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { createActionHandler } from "@/components/views/actions";
import { CardsView } from "@/components/views/cards-view";
import { DetailPageRenderer } from "@/components/views/detail-page-renderer";
import { RecordMark } from "@/components/views/record-mark";
import { SectionedCardsView } from "@/components/views/sectioned-cards-view";
import type { ViewActions, ViewRecord } from "@/components/views/types";
import { coverFace } from "@/lib/view-utils/card";
import { NoteContext } from "./context.ts";
import type { LoadedNote, Store, WaitingSuggestion } from "./store.ts";
import { Suggestions } from "./suggestions.tsx";

export interface Host {
  app: App;
  store: Store;
  matchTheme: boolean;
  openPage: (path: string, pane: PaneType | boolean) => void;
  openMarkdown: (path: string, line?: number) => void;
  openCollection: (type: VaultType, pane: PaneType | boolean) => void;
  openSuggestions: (pane?: PaneType | boolean) => void;
  openHome: (pane?: PaneType | boolean) => void;
  openSettings: () => void;
  /** Ask which type, then start a note of it. */
  newNote: () => void;
  newNoteOf: (type: VaultType) => void;
  /** Where the main pane is, for the sidebar: "home", "suggestions", "type:<id>" or nowhere of ours. */
  current: string | null;
  /** Whether the Kibako sidebar is in sight. */
  railShown: boolean;
}

const NOTE = "kibako-note:";
const COLLECTION = "kibako-type:";
/** Where the wordmark links in the web app. */
export const HOME_HREF = "/";
export const SUGGESTIONS_HREF = "kibako-suggestions:";
export const noteHref = (record: ViewRecord) => `${NOTE}${encodeURIComponent(record.id)}`;
export const collectionHref = (type: VaultType) => `${COLLECTION}${type.id}`;
export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The scoped root: palette, fonts, and links that open inside Obsidian. */
export function Root({ host, path, children }: { host: Host; path: string; children: ReactNode }) {
  const onClick = (event: MouseEvent) => {
    if (event.button > 1 || !(event.target instanceof Element)) return;
    const link = event.target.closest("a");
    const href = link?.getAttribute("href") ?? "";
    const pane = Keymap.isModEvent(event.nativeEvent);
    if (href.startsWith(NOTE)) host.openPage(decodeURIComponent(href.slice(NOTE.length)), pane);
    else if (href.startsWith(COLLECTION)) {
      const type = host.store.types.get(href.slice(COLLECTION.length));
      if (type) host.openCollection(type, pane);
    } else if (href === HOME_HREF) host.openHome(pane);
    else if (href === SUGGESTIONS_HREF) host.openSuggestions(pane);
    else if (link?.classList.contains("internal-link")) {
      void host.app.workspace.openLinkText(link.dataset.href ?? href, path, pane);
    } else return;
    event.preventDefault();
  };
  return (
    <NoteContext.Provider value={{ app: host.app, path }}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: delegated clicks of the real links inside */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link already fires click */}
      <div
        className={host.matchTheme ? "kibako kibako-match" : "kibako"}
        onClick={onClick}
        onAuxClick={onClick}
      >
        <Suspense fallback={null}>{children}</Suspense>
      </div>
    </NoteContext.Provider>
  );
}

function actionsFor(host: Host, notes: ReadonlyMap<string, LoadedNote>): ViewActions {
  return {
    detailHref: noteHref,
    onAction: createActionHandler({
      navigate: () => undefined,
      openExternal: (href) => window.open(href, "_blank", "noopener"),
      patchField: async (id, ref, value) => {
        const note = notes.get(id);
        const res = note && (await host.store.patch(note, ref, value));
        return res?.ok
          ? { ok: true }
          : { ok: false, error: { message: res?.message ?? "That note is gone." } };
      },
      archive: async () => ({ ok: false, error: { message: "Delete the note from its menu instead." } }),
      copy: (text) => navigator.clipboard.writeText(text),
      confirm: async () => false,
      notify: (_kind, message) => {
        new Notice(message);
      },
    }),
  };
}

/** One type's notes in the order given (a Bases view sorts and filters), or its A to Z index. */
function TypeCards({
  host,
  type,
  notes,
  index,
}: {
  host: Host;
  type: VaultType;
  notes: LoadedNote[];
  index: boolean;
}) {
  const { cards, sections } = type.view.collection;
  if (!cards) return null;
  const records = notes.map((n) => n.record);
  const shared = {
    records,
    config: cards,
    actions: actionsFor(host, new Map(notes.map((n) => [n.record.id, n]))),
    now: new Date(),
    timeZone: timeZone(),
  };
  return index && sections ? (
    <SectionedCardsView {...shared} sections={sections} />
  ) : (
    <CardsView {...shared} />
  );
}

export interface CardGroup {
  heading: string | null;
  notes: LoadedNote[];
}

/** `own`: the type whose own base this is, when it fills a tab; then it reads as that type's page. */
export function Collection({
  host,
  groups,
  skipped,
  own,
}: {
  host: Host;
  groups: CardGroup[];
  skipped: number;
  own: VaultType | null;
}) {
  const shown = new Set(groups.flatMap((g) => g.notes.map((n) => n.record.id)));
  const waiting = host.store.suggestions.filter((s) => shown.has(s.note)).length;
  const blocks = groups.flatMap(({ heading, notes }) =>
    [...new Set(notes.map((n) => n.type))].map((type, _i, all) => ({
      type,
      notes: notes.filter((n) => n.type === type),
      heading: all.length > 1 ? [heading, type.name].filter(Boolean).join(" · ") : heading,
    })),
  );
  const filed = own
    ? (host.store.collections().find((c) => c.type.id === own.id)?.files.length ?? 0)
    : skipped;
  return (
    <div
      className={
        own
          ? "mx-auto flex max-w-[84rem] flex-col gap-9 px-4 pt-6 pb-16 sm:px-8"
          : "flex flex-col gap-9 p-4 sm:p-6"
      }
    >
      {own ? (
        <div className="-mb-9">
          <PageHeader title={own.name} count={shown.size} countLabel="notes" description={own.about}>
            <button
              type="button"
              onClick={() => host.newNoteOf(own)}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              New {own.noun}
            </button>
          </PageHeader>
        </div>
      ) : null}
      {waiting > 0 ? (
        <p className="-mb-4 text-sm">
          <button type="button" className="link" onClick={() => host.openSuggestions()}>
            {waiting === 1 ? "1 suggested change waits" : `${waiting} suggested changes wait`} for you
          </button>
        </p>
      ) : null}
      {blocks.map(({ type, notes, heading }) => (
        <section key={`${heading}/${type.id}`} className="min-w-0">
          {heading === null ? null : <h2 className="t-section mb-4">{heading}</h2>}
          <TypeCards host={host} type={type} notes={notes} index={blocks.length === 1 && heading === null} />
        </section>
      ))}
      {blocks.length === 0 ? <NothingHere own={own} filed={filed} /> : null}
      {skipped > 0 ? (
        <p className="text-muted-foreground text-xs">
          {skipped === 1 ? "1 note is" : `${skipped} notes are`} left out: no “kibako” property, or a type
          that isn’t in _types.
        </p>
      ) : null}
    </div>
  );
}

function NothingHere({ own, filed }: { own: VaultType | null; filed: number }) {
  if (filed > 0)
    return (
      <EmptyState title="No notes match" illustration="search">
        Change the filter or the search above to see more.
      </EmptyState>
    );
  return (
    <EmptyState title={own ? `No ${own.name.toLowerCase()} yet` : "Nothing here yet"}>
      {own
        ? `Ask your assistant to save the first ${own.noun}, or write it yourself with “New ${own.noun}”.`
        : "Ask your assistant to save something, or use “New note” in the Kibako sidebar."}
    </EmptyState>
  );
}

function Problems({ problems, open }: { problems: Problem[]; open: (line: number) => void }) {
  if (problems.length === 0) return null;
  return (
    <section
      aria-label="Problems in this note"
      className="mb-7 rounded-md border border-pending/35 bg-pending-surface px-4 py-3 text-pending-foreground"
    >
      <p className="font-medium">
        {problems.length === 1 ? "One line needs a fix" : `${problems.length} lines need a fix`}
      </p>
      <ul className="mt-1.5 space-y-1">
        {problems.map((p) => (
          <li key={`${p.line}-${p.message}`}>
            <button type="button" className="link text-left" onClick={() => open(p.line)}>
              Line {p.line}
            </button>{" "}
            {p.message}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function NotePage({ host, note }: { host: Host; note: LoadedNote }) {
  const { type, record } = note;
  const { cards } = type.view.collection;
  const suggested: WaitingSuggestion[] = host.store.suggestions.filter((s) => s.note === record.id);
  const edit = (line?: number) => host.openMarkdown(record.id, line);
  return (
    <div className="mx-auto max-w-[70rem] px-4 py-6 sm:px-8 sm:py-8">
      <Problems problems={note.problems} open={edit} />
      <Suggestions host={host} items={suggested} className="mb-7" />
      <DetailPageRenderer
        data={record}
        config={note.detail}
        actions={{
          patchField: async (ref, value) => {
            const res = await host.store.patch(note, ref, value);
            return res.ok ? { ok: true } : { ok: false, error: { message: res.message } };
          },
        }}
        cover={cards?.cover ? coverFace(cards.cover, record.data, note.title) : undefined}
        leading={
          cards?.header.left?.some((e) => e.type === "avatar") ? (
            <RecordMark cards={cards} record={record} size="xl" />
          ) : undefined
        }
        now={new Date()}
        timeZone={timeZone()}
        meta={
          <a href={`${COLLECTION}${type.id}`} className="link">
            {type.name}
          </a>
        }
        toolbar={
          <button
            type="button"
            className={buttonVariants({ variant: "outline", size: "sm" })}
            onClick={() => edit()}
          >
            Edit note
          </button>
        }
      />
    </div>
  );
}

/** A note whose type is missing or broken: say which file to look at. */
export function BrokenType({ typeId, problems }: { typeId: string; problems: Problem[] }) {
  return (
    <div className="p-8">
      <h1 className="t-page">This note can’t be shown yet</h1>
      {problems.length === 0 ? (
        <p className="mt-3">
          There is no type called “{typeId}”. Add _types/{typeId}.md, or fix the note’s kibako property.
        </p>
      ) : (
        <>
          <p className="mt-3">_types/{typeId}.md needs a fix:</p>
          <ul className="mt-2 space-y-1">
            {problems.map((p) => (
              <li key={`${p.line}-${p.message}`}>
                Line {p.line}: {p.message}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
