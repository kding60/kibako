// Small text helpers shared by the note and type parsers. Line numbers are 1-based.

export interface Problem {
  line: number;
  message: string;
  severity: "error" | "warning";
}

/** The frontmatter between the opening and closing `---`, and where the body starts. */
export interface SplitNote {
  /** YAML source, or null when the note has no frontmatter. */
  yaml: string | null;
  /** 0-based index of the first body line. */
  bodyStart: number;
  /** Every line of the file, without line endings. */
  lines: string[];
}

export function splitNote(text: string): SplitNote {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trimEnd() !== "---") return { yaml: null, bodyStart: 0, lines };
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  if (end < 0) return { yaml: null, bodyStart: 0, lines };
  return { yaml: lines.slice(1, end).join("\n"), bodyStart: end + 1, lines };
}

/** "Things to do" → "things_to_do"; "" when nothing usable is left. */
export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** "prep_time" → "Prep time". */
export function labelOf(key: string): string {
  const words = key.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Inline markdown reduced to its words, for places that show plain text (a checklist row, a step). */
export function plain(text: string): string {
  return text
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/!?\[\[([^\]]+)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

/** What a line stands in: `> `, `- ` or `1. `, any number deep. */
const CONTAINERS = String.raw`(?:\s*(?:>|(?:[-*+]|\d{1,9}[.)])(?=\s)))*\s*`;
const OPENS = new RegExp(`^(${CONTAINERS})(\`{3,}(?=[^\`]*$)|~{3,})`);
const LIST_ITEM = new RegExp(`^${CONTAINERS}(?:[-*+]|\\d{1,9}[.)])\\s`);
const indentOf = (line: string) => line.length - line.trimStart().length;

/**
 * True on the lines of a ``` or ~~~ block, its fences included; call once per line, in order. A block
 * opened inside a list or quote also ends where that does. When unsure it says false: what is private
 * is taken out of anything that is not certainly code.
 */
export function fenceTracker(): (line: string) => boolean {
  let fence: { mark: string; quoted: boolean; inside: number } | null = null;
  let inList = false;
  return (line) => {
    if (fence) {
      const left = line.trim() !== "" && (fence.quoted ? !/^\s*>/.test(line) : indentOf(line) < fence.inside);
      if (!left) {
        const end = /^[\s>]*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
        if (end && end[0] === fence.mark[0] && end.length >= fence.mark.length) fence = null;
        return true;
      }
      fence = null;
    }
    const [, before = "", mark] = OPENS.exec(line) ?? [];
    // Four spaces in, outside a list, is a block of its own and not a fence.
    const opens = mark !== undefined && (inList || before.trim() !== "" || before.length < 4);
    if (LIST_ITEM.test(line)) inList = true;
    else if (/^\S/.test(line)) inList = false;
    if (!mark || !opens) return false;
    const inItem = /[-*+.)]\s*$/.test(before.trimEnd()) || (inList && before.length > 0);
    fence = { mark, quoted: before.includes(">"), inside: inItem ? Math.min(before.length, 2) : 0 };
    return true;
  };
}

/**
 * `text` with the `length` characters at `at` replaced, both counted as if every line ended in "\n".
 * Everything around them stays byte for byte; new lines end the way the lines there do.
 */
export function splice(text: string, at: number, length: number, words: string): string {
  const real = (index: number): number => {
    let seen = 0;
    let i = 0;
    for (; seen < index; i++) if (!(text[i] === "\r" && text[i + 1] === "\n")) seen += 1;
    return i;
  };
  const from = real(at);
  const to = real(at + length);
  const next = text.indexOf("\n", from);
  const near = next >= 0 ? next : text.lastIndexOf("\n");
  const eol = near > 0 && text[near - 1] === "\r" ? "\r\n" : "\n";
  return text.slice(0, from) + words.replaceAll("\n", eol) + text.slice(to);
}

/** The first paragraph that is not a heading, on one line. */
export function firstParagraph(text: string): string {
  return (
    text
      .split(/\r?\n\r?\n/)
      .find((p) => p.trim() !== "" && !p.trim().startsWith("#"))
      ?.replace(/\s+/g, " ")
      .trim() ?? ""
  );
}
