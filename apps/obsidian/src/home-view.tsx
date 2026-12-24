import { collectHighlights } from "@core/domain/client";
import type { ReactNode } from "react";
import { Home } from "./home.tsx";
import { KIBAKO_ICON } from "./icon.tsx";
import { ReactView } from "./react-view.tsx";
import { type Host, now, timeZone } from "./ui.tsx";

export const HOME_VIEW = "kibako-home";
const COMING_UP = 6;
const RECENT = 8;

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
    const others = store.otherNotes();
    const [sources, recent] = await Promise.all([
      Promise.all(
        collections.map(async ({ type, files }) => {
          const rules = type.view.collection.highlights?.rules;
          const notes = rules ? await store.readAll(files) : [];
          return { rules, records: notes.map((n) => n.record) };
        }),
      ),
      Promise.all(
        [...collections.flatMap((c) => c.files), ...others]
          .sort((a, b) => b.stat.mtime - a.stat.mtime)
          .slice(0, RECENT)
          .map(async (file) => ({ file, note: (await store.readAll([file]))[0] ?? null })),
      ),
    ]);
    return (
      <Home
        host={host}
        collections={collections}
        others={others.length}
        highlights={collectHighlights(sources, { now: now(), timeZone: timeZone() }, COMING_UP)}
        recent={recent}
      />
    );
  }
}
