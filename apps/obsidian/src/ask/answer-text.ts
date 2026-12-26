// The markdown an assistant writes in a chat, taken apart to be drawn. Not by Obsidian: that would load pictures
// from the web and run blocks of other plugins, and words that came out of a note could ask for either.

export type Span =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "strong" | "em"; spans: Span[] }
  /** `[[Name]]` */
  | { kind: "note"; to: string; text: string }
  | { kind: "link"; href: string; text: string };

export interface Item {
  spans: Span[];
  /** How deep it stands, from 0. */
  depth: number;
  /** The number it was given; null for a bullet. */
  number: number | null;
}

export type Block =
  | { kind: "paragraph" | "heading"; spans: Span[] }
  | { kind: "code"; text: string }
  | { kind: "list"; items: Item[] }
  | { kind: "table"; rows: Span[][][] }
  | { kind: "rule" };

const SPAN =
  /(`+)(?!`)([\s\S]*?[^`])\1(?!`)|!?\[\[([^\][|\n]+)(?:\|([^\][\n]+))?\]\]|!?\[([^\][\n]*)\]\(<?(https?:\/\/[^\s)>]+)>?(?:\s+"[^"\n]*")?\)|(https?:\/\/[^\s<>)\]]*[^\s<>)\].,;:!?'"])|\*\*(?=\S)([\s\S]*?\S)\*\*|(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\p{L}\p{N}_])/u;

export function spansOf(text: string): Span[] {
  const out: Span[] = [];
  const put = (words: string) => {
    if (words !== "") out.push({ kind: "text", text: words.replace(/\\([\\`*_[\]|#<>~-])/g, "$1") });
  };
  let rest = text;
  while (rest !== "") {
    const m = SPAN.exec(rest);
    if (!m) break;
    put(rest.slice(0, m.index));
    const [all, , code, note, called, name, href, bare, strong, star, line] = m;
    const em = star ?? line;
    if (code !== undefined) out.push({ kind: "code", text: code });
    else if (note !== undefined)
      out.push({ kind: "note", to: note.trim(), text: (called ?? note.replace(/#/g, " › ")).trim() });
    else if (href !== undefined) out.push({ kind: "link", href, text: name || href });
    else if (bare !== undefined) out.push({ kind: "link", href: bare, text: bare });
    else if (strong !== undefined) out.push({ kind: "strong", spans: spansOf(strong) });
    else if (em !== undefined) out.push({ kind: "em", spans: spansOf(em) });
    rest = rest.slice(m.index + all.length);
  }
  put(rest);
  return out;
}

/** Backticks with more of them on the same line are code within the words. */
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;
const ITEM = /^(\s*)(?:[-*+]|(\d{1,4})[.)])\s+(.*)$/;
const ROW = /^\s*\|.*\|\s*$/;
const cellsOf = (line: string): Span[][] =>
  line
    .trim()
    .slice(1, -1)
    // Not at a bar inside a link or one written as such.
    .split(/(?<!\\)\|(?![^[\]]*\]\])/)
    .map((c) => spansOf(c.trim()));

/** Also right for a text that is still being written. */
export function blocksOf(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  let words: string[] = [];
  const end = () => {
    if (words.length > 0) out.push({ kind: "paragraph", spans: spansOf(words.join("\n")) });
    words = [];
  };
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? "";
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      end();
      const code: string[] = [];
      for (at++; at < lines.length && !(lines[at] ?? "").trim().startsWith(fence); at++)
        code.push(lines[at] ?? "");
      out.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      end();
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      end();
      out.push({ kind: "rule" });
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    if (heading !== undefined) {
      end();
      out.push({ kind: "heading", spans: spansOf(heading) });
      continue;
    }
    if (ROW.test(line)) {
      end();
      const rows: Span[][][] = [];
      const first = at;
      for (; at < lines.length && ROW.test(lines[at] ?? ""); at++)
        if (at !== first + 1 || !/^[\s|:-]+$/.test(lines[at] ?? "")) rows.push(cellsOf(lines[at] ?? ""));
      at--;
      if (rows.length > 0) out.push({ kind: "table", rows });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      end();
      const [, indent = "", number, said = ""] = item;
      const box = /^\[([ xX])\]\s+/.exec(said);
      const written = box ? `${box[1] === " " ? "☐" : "☑"} ${said.slice(box[0].length)}` : said;
      const next: Item = {
        spans: spansOf(written),
        depth: Math.min(Math.floor(indent.replace(/\t/g, "    ").length / 2), 3),
        number: number === undefined ? null : Number(number),
      };
      const last = out.at(-1);
      // A blank line between two items does not end the list.
      if (last?.kind === "list") last.items.push(next);
      else out.push({ kind: "list", items: [next] });
      continue;
    }
    const list = out.at(-1);
    if (
      words.length === 0 &&
      list?.kind === "list" &&
      /^\s{2,}\S/.test(line) &&
      lines[at - 1]?.trim() !== ""
    ) {
      list.items.at(-1)?.spans.push({ kind: "text", text: " " }, ...spansOf(line.trim()));
      continue;
    }
    words.push(line.replace(/^\s*>\s?/, ""));
  }
  end();
  return out;
}
