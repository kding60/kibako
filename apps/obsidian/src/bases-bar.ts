// Obsidian's bar above a base (its views, how many results, Filter, Search). Above a collection's page it says
// what the page says already, so what is of use there stands in the page's own header. None of this is in
// Obsidian's published types: where a part is missing, there is no `Bar`, and Obsidian's own stays.
import type { App, BasesViewConfig, QueryController, TFile } from "obsidian";

export interface Bar {
  /** Opens Obsidian's row to type in, or closes it. */
  search: () => void;
  /** The base's other views, such as Obsidian's own table, and the bar itself. */
  others: { name: string; open: () => void }[];
}

interface Inside {
  /** What the filters let through, whatever is searched for. */
  results?: Map<TFile, unknown>;
  searchMenu?: { toggle?: () => void };
  getQueryViewNames?: () => string[];
  selectView?: (name: string) => void;
  view?: { focus?: () => void };
}

/** Null too while a filter or a limit leaves some of `files` out: the bar is then the only sign of why. */
export function barOf(
  { metadataCache }: Pick<App, "metadataCache">,
  controller: QueryController,
  config: BasesViewConfig,
  files: readonly TFile[],
  showBar: () => void,
): Bar | null {
  const inside = controller as Inside;
  const { results, searchMenu } = inside;
  if (!results || !searchMenu?.toggle || !inside.getQueryViewNames || !inside.selectView) return null;
  const cache = metadataCache as { isUserIgnored?: (path: string) => boolean };
  // Those in Obsidian's own "Excluded files" are in no base.
  if (files.some((file) => !results.has(file) && !cache.isUserIgnored?.(file.path))) return null;
  const { getShownCount } = config as { getShownCount?: (of: number) => number };
  if ((getShownCount?.call(config, results.size) ?? results.size) < results.size) return null;
  return {
    search: () => searchMenu.toggle?.(),
    others: [
      ...inside
        .getQueryViewNames()
        .filter((name) => name !== config.name)
        .map((name) => ({
          name,
          open: () => {
            inside.selectView?.(name);
            inside.view?.focus?.();
          },
        })),
      { name: "Filter bar", open: showBar },
    ],
  };
}
