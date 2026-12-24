import {
  arrange,
  type BrowseState,
  type CollectionSpec,
  currentBrowse,
  isNarrowed,
  narrow,
} from "@core/vault/view";
import { type FocusEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { BrowseBar } from "./browse-bar.tsx";
import { CardsView } from "./cards-view.tsx";
import { EmptyState } from "./chrome/empty-state.tsx";
import { SectionedCardsView } from "./sectioned-cards-view.tsx";
import type { CollectionProps, ViewRecord } from "./types.ts";

export interface CollectionViewProps extends CollectionProps<CollectionSpec> {
  /** What was chosen the last time this collection was open. */
  browse?: BrowseState;
  /** Keeps what is chosen now. */
  onBrowse: (state: BrowseState) => void;
  /** Opens one of these by chance. */
  onPick?: (records: readonly ViewRecord[]) => void;
}

/** A type's whole collection: what stands above it to find a note with, then its cards or its index. */
export function CollectionView({
  browse,
  onBrowse,
  onPick,
  config,
  records,
  ...shared
}: CollectionViewProps) {
  const [chosen, setChosen] = useState(browse);
  const { cards, sections, browse: spec } = config;
  if (!spec)
    return sections ? (
      <SectionedCardsView {...shared} records={records} config={cards} sections={sections} />
    ) : (
      <CardsView {...shared} records={records} config={cards} />
    );
  const state = currentBrowse(spec, chosen);
  const left = narrow(records, spec, state);
  const groups = arrange(left, spec, state);
  const arranged = groups.flatMap((g) => g.records);
  return (
    <div>
      <BrowseBar
        spec={spec}
        state={state}
        records={records}
        shown={left.length}
        onChange={(next) => {
          setChosen(next);
          onBrowse(next);
        }}
        onPick={onPick && (() => onPick(left))}
      />
      {left.length === 0 ? (
        <EmptyState title="No notes match" illustration="search">
          Change what is chosen above to see more.
        </EmptyState>
      ) : (
        <KeepsFocus>
          {sections ? (
            <SectionedCardsView
              {...shared}
              records={arranged}
              config={cards}
              sections={sections}
              // By name with nothing chosen it is the plain A to Z, with its letters.
              groups={state.sort === "" && !isNarrowed(state) ? undefined : groups}
            />
          ) : (
            <CardsView {...shared} records={arranged} config={cards} />
          )}
        </KeepsFocus>
      )}
    </div>
  );
}

/** Rating a note can take it out of what is shown. Then the one that takes its place has the focus. */
function KeepsFocus({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<{ id: string; at: number } | null>(null);
  const rows = () => [...(box.current?.querySelectorAll<HTMLElement>("[data-record-id]") ?? [])];
  const onFocus = (event: FocusEvent) => {
    const row = event.target.closest<HTMLElement>("[data-record-id]");
    last.current = row?.dataset.recordId ? { id: row.dataset.recordId, at: rows().indexOf(row) } : null;
  };
  useLayoutEffect(() => {
    const was = last.current;
    const doc = box.current?.ownerDocument;
    if (!was || !doc || doc.activeElement !== doc.body) return;
    const now = rows();
    if (now.some((row) => row.dataset.recordId === was.id)) return;
    const row = now[was.at] ?? now.at(-1);
    (row?.querySelector<HTMLElement>("[role=slider]") ?? row?.querySelector("a"))?.focus();
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only watches where the focus is
    <div ref={box} onFocus={onFocus}>
      {children}
    </div>
  );
}
