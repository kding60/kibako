import {
  arrange,
  type BrowseState,
  type CollectionSpec,
  currentBrowse,
  dressed,
  emptyFields,
  firstBrowse,
  GIVEN,
  inView,
  isArchived,
  isNarrowed,
  type Look,
  narrow,
  PLAIN_LOOK,
  withoutEmpty,
} from "@core/vault/view";
import {
  type FocusEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArchivedMenu, BrowseBar } from "./browse-bar.tsx";
import { CardsView, cardWidth } from "./cards-view.tsx";
import { buttonClass } from "./chrome/button.ts";
import { EmptyState } from "./chrome/empty-state.tsx";
import { SectionedCardsView } from "./sectioned-cards-view.tsx";
import { TableView } from "./table-view.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";
import { forCovers, hasPicture, withoutSaid } from "./utils/card.ts";

export interface CollectionViewProps extends CollectionProps<CollectionSpec> {
  /** What was chosen the last time this collection was open. */
  browse?: BrowseState;
  /** Keeps what is chosen now. */
  onBrowse: (state: BrowseState) => void;
  /** Opens one of these by chance. */
  onPick?: (records: readonly ViewRecord[]) => void;
  /** One of several on the page. */
  part?: boolean;
  /** How the person wants to see it. The same object until that changes, as the cards drawn with it are kept. */
  look?: Look;
  /** Puts the order in the page's header, when there is nothing else to choose. */
  inHeader?: (order: ReactNode) => ReactNode;
}

/** Without a `browse` in the type there is only what was put away to choose. */
const PLAIN: BrowseState = { seen: "all", filters: {}, sort: GIVEN };

/** A type's whole collection: what stands above it to find a note with, then its cards, its index or its table. */
export function CollectionView({
  browse,
  onBrowse,
  onPick,
  part = false,
  look = PLAIN_LOOK,
  inHeader,
  config: { cards: own, sections: apart, table: compared, browse: offered },
  records: all,
  ...shared
}: CollectionViewProps) {
  const { layout, pictures } = look;
  const hidden = look.hidden.join("\n");
  // Not the size and how close the rows are: those are CSS, and no note is drawn again for them.
  const config = useMemo(
    () =>
      dressed(
        {
          cards: own,
          ...(apart ? { sections: apart } : {}),
          ...(compared ? { table: compared } : {}),
          ...(offered ? { browse: offered } : {}),
        },
        {
          ...(layout ? { layout } : {}),
          ...(pictures === false ? { pictures } : {}),
          hidden: hidden === "" ? [] : hidden.split("\n"),
        },
      ),
    [own, apart, compared, offered, layout, pictures, hidden],
  );
  const [chosen, setChosen] = useState(browse);
  const box = useRef<HTMLDivElement>(null);
  const keep = (next: BrowseState) => {
    setChosen(next);
    onBrowse(next);
  };
  const archived = useMemo(() => all.filter(isArchived).length, [all]);
  const show = archived > 0 ? chosen?.archived : undefined;
  // The last one was taken out: the next to be archived must not be all there is to see.
  const over = archived === 0 && chosen?.archived === "only" ? chosen : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `keep` is made anew each time
  useEffect(() => {
    if (over) keep({ ...over, archived: undefined });
  }, [over]);
  const records = useMemo(() => inView(all, show), [all, show]);
  const { cards, sections, table, browse: spec } = useFilled(config, records);
  const { cover } = cards;
  const pictured = useMemo(
    () => cover !== undefined && records.some((r) => hasPicture(cover, r.data)),
    [cover, records],
  );
  // Lines of a table or an index have no cover to say its label.
  const drawn = useMemo(() => forCovers(cards, pictured), [cards, pictured]);
  const state = spec && currentBrowse(spec, chosen);
  // The headings of the table turn the order round. Elsewhere nothing would say so, or turn it back.
  if (state && !table) delete state.reverse;
  // Notes under the values of a choice get headings; words anyone can write would each have their own.
  const by = spec?.sorts.find((s) => s.field === state?.sort && s.order && !(s.field in state.filters));
  // Only a choice has one value: of a list, the card still has the others to say.
  const filled = (spec?.filters ?? []).flatMap((f) =>
    f.order && f.field in (state?.filters ?? {}) ? f.field : [],
  );
  const chosenOnly = filled.join("\n");
  const said = [...filled, ...(by ? [by.field] : [])].join("\n");
  const [plain, line, apartLine] = useMemo(() => {
    const fields = (text: string) => (text === "" ? [] : text.split("\n"));
    return [
      withoutSaid(drawn, fields(said)),
      withoutSaid(cards, fields(said)),
      // Those above the list don't stand under its headings.
      withoutSaid(cards, fields(chosenOnly)),
    ];
  }, [drawn, cards, said, chosenOnly]);
  const putAway = part ? (
    <p className="text-muted-foreground text-sm">Only archived notes here.</p>
  ) : (
    <EmptyState
      title={archived === 1 ? "The only note here is archived" : `All ${archived} notes here are archived`}
      illustration="search"
      action={
        <button
          type="button"
          className={buttonClass.outline}
          onClick={() => {
            keep({ ...(chosen ?? (spec ? firstBrowse(spec) : PLAIN)), archived: "with" });
            // This button is about to go.
            box.current?.focus();
          }}
        >
          Show archived
        </button>
      }
    >
      Archiving only puts a note out of sight.
    </EmptyState>
  );
  if (!spec || !state)
    return (
      <Shown box={box} archived={show} look={look}>
        {archived > 0 ? (
          <div className="mb-6 -ml-2 flex text-sm">
            <ArchivedMenu
              all={archived}
              left={archived}
              value={show}
              onChange={(next) => keep({ ...(chosen ?? PLAIN), ...next })}
            />
          </div>
        ) : null}
        {records.length === 0 && archived > 0 ? (
          putAway
        ) : (
          <KeepsFocus>
            {table ? (
              <TableView
                {...shared}
                groups={[{ heading: null, records: [...records] }]}
                config={cards}
                table={table}
              />
            ) : sections ? (
              <SectionedCardsView {...shared} records={records} config={cards} sections={sections} />
            ) : (
              <CardsView {...shared} records={records} config={drawn} />
            )}
          </KeepsFocus>
        )}
      </Shown>
    );
  const left = narrow(records, spec, state);
  const groups = arrange(left, spec, state);
  const arranged = groups.flatMap((g) => g.records);
  const choose = (next: BrowseState) => {
    // An order no note has a value for is only set aside: narrowing keeps it for when one does.
    const { sort, reverse } = chosen ?? firstBrowse(config.browse ?? spec);
    const same = next.sort === state.sort && (next.reverse ?? false) === (state.reverse ?? false);
    keep(same ? { ...next, sort, ...(reverse ? { reverse } : {}) } : next);
  };
  return (
    <Shown box={box} archived={show} look={look} sorted={spec.as_given && state.sort !== GIVEN}>
      <BrowseBar
        spec={spec}
        state={state}
        records={records}
        archived={{
          all: archived,
          left: narrow(archived > 0 ? inView(all, "only") : [], spec, state).length,
        }}
        shown={left.length}
        onChange={choose}
        turns={table !== undefined}
        onPick={onPick && (() => onPick(left))}
        inHeader={inHeader}
      />
      {records.length === 0 && archived > 0 ? (
        putAway
      ) : left.length === 0 ? (
        <EmptyState title="No notes match" illustration="search">
          Change what is chosen above to see more.
        </EmptyState>
      ) : (
        <KeepsFocus>
          {table ? (
            <TableView
              {...shared}
              groups={groups}
              config={cards}
              table={table}
              order={{
                state,
                sorts: new Map([
                  ["", false],
                  ...spec.sorts.map((s) => [s.field, s.high_first === true] as const),
                ]),
                onChange: ({ sort, reverse = false }) => choose({ ...state, sort, reverse }),
              }}
            />
          ) : sections ? (
            <SectionedCardsView
              {...shared}
              records={arranged}
              config={line}
              firstConfig={apartLine}
              sections={sections}
              // By name with nothing chosen it is the plain A to Z, with its letters.
              groups={
                sections.rest.letters && ["", GIVEN].includes(state.sort) && !isNarrowed(state)
                  ? undefined
                  : groups
              }
            />
          ) : (
            <CardsView
              {...shared}
              records={arranged}
              config={plain}
              // With no value on any of them there is nothing to put them under.
              groups={by && groups.some((g) => g.heading !== null) ? groups : undefined}
              nameless={by && `No ${by.label.toLowerCase()}`}
            />
          )}
        </KeepsFocus>
      )}
    </Shown>
  );
}

/** With only what was put away in it, no note has to say that it was. How close and wide things are is CSS alone. */
function Shown({
  box,
  archived,
  look,
  sorted,
  children,
}: {
  box: RefObject<HTMLDivElement | null>;
  archived: BrowseState["archived"];
  look: Look;
  /** In an order chosen here, over the one they were given in. */
  sorted?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-archived={archived}
      data-compact={look.compact}
      data-size={look.size}
      data-sorted={sorted || undefined}
      style={cardWidth(look.size)}
      className="group/shown outline-none"
    >
      {children}
    </div>
  );
}

/** Its table compares only what some note has, chosen or not, and so do its orders. The same table until that changes, as its lines are kept. */
function useFilled(config: CollectionSpec, records: readonly ViewRecord[]): CollectionSpec {
  const { table, browse, ...rest } = config;
  const empty = useMemo(() => emptyFields({ table, browse }, records).join("\n"), [table, browse, records]);
  const filled = useMemo(
    () => withoutEmpty({ table, browse }, empty === "" ? [] : empty.split("\n")),
    [table, browse, empty],
  );
  return { ...rest, ...filled };
}

/** Rating a note can take it out of what is shown. Then the one that takes its place has the focus. */
function KeepsFocus({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<{ id: string; at: number; times: number; before: number } | null>(null);
  const rows = () => [...(box.current?.querySelectorAll<HTMLElement>("[data-record-id]") ?? [])];
  const of = (all: HTMLElement[], id: string) => all.filter((row) => row.dataset.recordId === id);
  const onFocus = (event: FocusEvent) => {
    const row = event.target.closest<HTMLElement>("[data-record-id]");
    const id = row?.dataset.recordId;
    if (!row || !id) {
      last.current = null;
      return;
    }
    const all = rows();
    const same = of(all, id);
    last.current = { id, at: all.indexOf(row), times: same.length, before: same.indexOf(row) };
  };
  useLayoutEffect(() => {
    const was = last.current;
    const doc = box.current?.ownerDocument;
    if (!was || !doc || doc.activeElement !== doc.body) return;
    const now = rows();
    // Under another heading it is drawn anew, and the focus went with the old one. Where it stood twice and one
    // is gone, the other may be far down the page: the next one here has the focus instead.
    const left = of(now, was.id);
    const [moved] = left;
    if (moved && left.length >= was.times) return moved.querySelector("a")?.focus();
    // With all of them gone, those that stood above this one no longer count.
    const row = now[left.length > 0 ? was.at : was.at - was.before] ?? now.at(-1);
    (row?.querySelector<HTMLElement>("[role=slider]") ?? row?.querySelector("a"))?.focus();
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only watches where the focus is
    <div ref={box} onFocus={onFocus}>
      {children}
    </div>
  );
}
