// What of a note may leave the vault for the public site. Comments never do, and a link to a note that
// is not published keeps its words but not the note's name or path.
import { fenceTracker } from "./text.ts";

/** Obsidian comments (`%% … %%`) and HTML comments removed, code left alone. An unclosed one runs to the end. */
export function withoutComments(text: string): string {
  const fenced = fenceTracker();
  let open: "%%" | "-->" | null = null;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (open === null && fenced(line)) {
      out.push(line);
      continue;
    }
    let rest = line;
    let kept = "";
    let touched = open !== null;
    while (rest !== "") {
      if (open !== null) {
        const end = rest.indexOf(open);
        if (end < 0) break;
        rest = rest.slice(end + open.length);
        open = null;
        continue;
      }
      const m = /%%|<!--/.exec(rest);
      if (!m) {
        kept += rest;
        break;
      }
      touched = true;
      kept += rest.slice(0, m.index);
      rest = rest.slice(m.index + m[0].length);
      open = m[0] === "%%" ? "%%" : "-->";
    }
    if (!touched || kept.trim() !== "") out.push(touched ? kept.trimEnd() : line);
  }
  return out.join("\n");
}

/**
 * Wikilinks as ordinary markdown. `hrefOf` gives a published note's address, or null: then only the
 * link's own words stay (its alias, or the name as written). Embeds have no place on the site and go.
 */
export function publicLinks(text: string, hrefOf: (target: string) => string | null): string {
  return text
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_all, target: string, alias?: string) => {
      const path = target.split("#")[0]?.trim() ?? "";
      const words = (alias ?? path.split("/").at(-1) ?? "").trim().replace(/[[\]]/g, "");
      const href = path === "" ? null : hrefOf(path);
      return href === null ? words : `[${words}](${href})`;
    });
}
