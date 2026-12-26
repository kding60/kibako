import { collectHighlights, type Highlight } from "@core/vault/view";
import type { ViewRecord } from "@core/views";
import type { TFile } from "obsidian";
import type { ReactNode } from "react";
import { arranged } from "./arrangement.ts";
import { Home, type Recent } from "./home.tsx";
import { KIBAKO_ICON } from "./icon.tsx";
import { ReactView } from "./react-view.tsx";
import type { Store, TypeCollection } from "./store.ts";
import { type Host, now, timeZone } from "./ui.tsx";

export const HOME_VIEW = "kibako-home";
const COMING_UP = 6;
const RECENT = 8;

/** The notes of the collections that remind of something, and by which rules. */
export const reminding = (store: Store, collections: readonly TypeCollection[]) =>
  Promise.all(
    collections.map(async ({ type, files }) => {
      const rules = type.view.collection.highlights?.rules;
      const read = rules ? await store.readAll(files) : [];
      return { rules, records: read.map((n) => n.record) };
    }),
  );

/** What is coming up in these collections, and what changed last in them and in `notes`. */
export async function lately(
  store: Store,
  collections: readonly TypeCollection[],
  notes: readonly TFile[],
): Promise<{ highlights: Highlight<ViewRecord>[]; recent: Recent[] }> {
  const [sources, recent] = await Promise.all([
    reminding(store, collections),
    Promise.all(
      [...collections.flatMap((c) => c.files), ...notes]
        .sort((a, b) => b.stat.mtime - a.stat.mtime)
        .slice(0, RECENT)
        .map(async (file) => ({ file, note: (await store.readAll([file]))[0] ?? null })),
    ),
  ]);
  return {
    highlights: collectHighlights(sources, { now: now(), timeZone: timeZone() }, COMING_UP),
    recent,
  };
}

/** The first page: what waits for you, what is coming up, and what changed lately. */
export class HomeView extends ReactView {
  override navigation = true;

  getViewType(): string {
    return HOME_VIEW;
  }

  getDisplayText(): string {
    return "Home";
  }

  override getIcon(): string {
    return KIBAKO_ICON;
  }

  protected async draw(host: Host): Promise<ReactNode> {
    const { store } = host;
    const collections = store.collections();
    const { highlights, recent } = await lately(
      store,
      collections,
      store.ordinaryNotes().filter((f) => !store.isArchived(f)),
    );
    return (
      <Home
        host={host}
        listing={arranged(store.listing(), host.sidebar)}
        days={store.days().length}
        highlights={highlights}
        recent={recent}
      />
    );
  }
}
