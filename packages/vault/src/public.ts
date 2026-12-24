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

const LINK =
  /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*(<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
const DEFINITION = /^[ >]{0,3}\[([^\]]+)\]:\s*(<[^>\n]*>|\S+).*$/;
/** `<img src="…">`, `</div>`; not `<https://…>`. */
const TAG = /<\/?[a-z][a-z0-9-]*(?:[\s/][^>]*)?>/gi;

const isWeb = (address: string) => /^(?:https?:\/\/|mailto:)/i.test(address);

function noteAt(address: string): string {
  const path = address.split("#")[0] ?? "";
  try {
    return decodeURIComponent(path).replace(/^(?:\.?\.?\/)+/, "");
  } catch {
    return path;
  }
}

/**
 * Links as a reader may see them. `hrefOf` gives a published note's address, or null: then only the
 * link's own words stay (its alias, or the name as written). Addresses on the web stay. Pictures and
 * embeds have no place in the text and go, and so do HTML tags, which may name files. Code is left alone.
 */
export function publicLinks(text: string, hrefOf: (target: string) => string | null): string {
  const to = (words: string, path: string) => {
    const href = path === "" ? null : hrefOf(path);
    return href === null ? words : `[${words}](${href})`;
  };
  const prose = (part: string) => {
    const gone = new Set<string>();
    const kept = part
      .split("\n")
      .filter((line) => {
        const [, name = "", address = ""] = DEFINITION.exec(line) ?? [];
        if (name === "" || isWeb(address.replace(/^</, ""))) return true;
        gone.add(name.toLowerCase());
        return false;
      })
      .join("\n");
    return kept
      .replace(TAG, "")
      .replace(/!?\[([^\]]+)\]\[([^\]]*)\]/g, (all, words: string, name: string) =>
        gone.has((name || words).toLowerCase()) ? words : all,
      )
      .replace(LINK, (all, picture: string, words: string, raw: string) => {
        const address = raw.replace(/^<|>$/g, "");
        if (picture) return words;
        return isWeb(address) ? all : to(words, noteAt(address));
      })
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_all, target: string, alias?: string) => {
        const path = target.split("#")[0]?.trim() ?? "";
        return to((alias ?? path.split("/").at(-1) ?? "").trim().replace(/[[\]]/g, ""), path);
      });
  };

  const fenced = fenceTracker();
  const parts: { code: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const code = fenced(line);
    const last = parts.at(-1);
    if (last?.code === code) last.lines.push(line);
    else parts.push({ code, lines: [line] });
  }
  return parts.map(({ code, lines }) => (code ? lines.join("\n") : prose(lines.join("\n")))).join("\n");
}
