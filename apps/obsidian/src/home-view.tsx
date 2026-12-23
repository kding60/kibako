import type { ReactNode } from "react";
import { collectHighlights } from "@/lib/view-utils/signals";
import { Home } from "./home.tsx";
import { KIBAKO_ICON } from "./icon.tsx";
import { ReactView } from "./react-view.tsx";
import { type Host, timeZone } from "./ui.tsx";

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
    const [sources, recent] = await Promise.all([
      Promise.all(
        collections.map(async ({ type, files }) => {
          const rules = type.view.collection.highlights?.rules;
          const notes = rules ? await store.readAll(files) : [];
          return { rules, records: notes.map((n) => n.record) };
        }),
      ),
      store.readAll(
        collections
          .flatMap((c) => c.files)
          .sort((a, b) => b.stat.mtime - a.stat.mtime)
          .slice(0, RECENT),
      ),
    ]);
    return (
      <Home
        host={host}
        collections={collections}
        highlights={collectHighlights(sources, { now: new Date(), timeZone: timeZone() }, COMING_UP)}
        recent={recent}
      />
    );
  }
}
