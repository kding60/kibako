import { expect, it, vi } from "vitest";
import type { Store } from "../src/store.ts";

vi.mock("obsidian", () => ({
  EditorSuggest: class {
    context = null;
    constructor(readonly app: unknown) {}
    close() {
      this.context = null;
    }
  },
  TFile: class {},
}));
const { LinkSuggest } = await import("../src/link-suggest.ts");

const person = { id: "person", name: "People", noun: "person" };
const fileOf = (name: string) => ({ basename: name, path: `people/${name}.md` });
const priya = {
  file: fileOf("Priya Raman"),
  type: person,
  titles: ["Priya Raman"],
  aliases: ["Pip"],
  archived: false,
  first: false,
};

/** One note with the cursor at its end. */
function writing(text: string) {
  let lines = text.split("\n");
  const end = { line: lines.length - 1, ch: lines.at(-1)?.length ?? 0 };
  const editor = {
    getLine: (line: number) => lines[line] ?? "",
    getRange: (from: { line: number; ch: number }, to: { line: number; ch: number }) =>
      lines
        .slice(from.line, to.line + 1)
        .map((l, i, all) => l.slice(i === 0 ? from.ch : 0, i === all.length - 1 ? to.ch : undefined))
        .join("\n"),
    replaceRange: (words: string, from: { line: number; ch: number }, to: { ch: number }) => {
      lines = lines.map((l, i) => (i === from.line ? l.slice(0, from.ch) + words + l.slice(to.ch) : l));
    },
    setCursor: vi.fn(),
    focus: vi.fn(),
  };
  const linkable = vi.fn(() => [priya]);
  const make = vi.fn((name: string, then: (file: unknown) => void) => then(fileOf(name)));
  const generateMarkdownLink = (to: { basename: string }, _from: string, _sub: unknown, words?: string) =>
    `[[${to.basename}${words === to.basename ? "" : `|${words}`}]]`;
  const suggest = new LinkSuggest(
    { fileManager: { generateMarkdownLink } } as never,
    { ready: true, linkable, types: new Map([["person", person]]) } as unknown as Store,
    () => true,
    make as never,
  );
  const file = { path: "daily/2026-12-22.md" };
  const info = suggest.onTrigger(end, editor as never, file as never);
  const context = info && { ...info, editor, file };
  const offered = context ? suggest.getSuggestions() : [];
  const choose = (n: number) => {
    suggest.context = context as never;
    suggest.selectSuggestion(offered[n] as never);
    return lines.join("\n");
  };
  return { info, offered, choose, make, editor };
}

it("writes an ordinary link in place of what was typed, with the cursor after it", () => {
  const { choose, editor } = writing("Slow day.\nTea with @raman");
  expect(choose(0)).toBe("Slow day.\nTea with [[Priya Raman]]");
  expect(editor.setCursor).toHaveBeenCalledWith({ line: 1, ch: 24 });
});

it("keeps a nickname as the words of the link, also in a table", () => {
  expect(writing("@Pri").choose(0)).toBe("[[Priya Raman]]");
  expect(writing("@pip").choose(0)).toBe("[[Priya Raman|Pip]]");
  expect(writing("| @pip").choose(0)).toBe("| [[Priya Raman\\|Pip]]");
  expect(writing("> | @pip").choose(0)).toBe("> | [[Priya Raman\\|Pip]]");
});

it("makes a note for a name that has none, and only for one written as a name", () => {
  const shah = writing("Met @Priya Shah");
  expect(shah.offered).toEqual([{ make: "Priya Shah" }]);
  expect(shah.choose(0)).toBe("Met [[Priya Shah]]");
  expect(shah.make).toHaveBeenCalledOnce();
  expect(writing("@Priya Raman").offered).toHaveLength(1);
  expect(writing("@home").offered).toEqual([]);
});

it("stays away in properties, code and addresses", () => {
  for (const text of ["---\nmet: @pri", "```\n@pri", "me@pri", "ask @Bob about it :smi"])
    expect(writing(text).info).toBeNull();
});
