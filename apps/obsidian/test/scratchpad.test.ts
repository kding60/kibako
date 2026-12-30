// What is chosen in the scratchpad becomes a note in the inbox, and no word is lost on the way.
import { TFile, TFolder } from "obsidian";
import { expect, it, vi } from "vitest";
import { keepSelection, nameFor } from "../src/scratchpad.ts";

it.each([
  ["## Trip to Lyon\nPack.", "Trip to Lyon"],
  ["- [ ] ask **Priya**: when?", "ask Priya when"],
  ["```js\nconst a = 1;\n```", "Untitled"],
  ["```js\nconst a = 1;\n```\nSorts the list", "Sorts the list"],
  [`${"word ".repeat(30)}`, "word word word word word word word word word word word word"],
  ["x".repeat(90), "x".repeat(60)],
  [`${"x".repeat(59)}🌱🌱`, `${"x".repeat(59)}🌱`],
])("names it after its first words: %j", (text, name) => expect(nameFor(text)).toBe(name));

function setUp(text: string, [start, end]: [number, number], folders: string[], files: string[] = []) {
  const doc = { text };
  const made = (kind: object, path: string, inside: string[]) =>
    Object.assign(kind, { path, name: path, children: inside.map((name) => ({ name })) });
  const vault = {
    getRoot: () => ({ children: folders.map((path) => made(new TFolder(), path, files)) }),
    createFolder: vi.fn(async () => {}),
  };
  // One line, so a place in it is only its `ch`.
  const editor = {
    getCursor: (side: string) => ({ line: 0, ch: side === "from" ? start : end }),
    getRange: (from: { ch: number }, to: { ch: number }) => doc.text.slice(from.ch, to.ch),
    replaceRange: (words: string, from: { ch: number }, to: { ch: number }) => {
      doc.text = doc.text.slice(0, from.ch) + words + doc.text.slice(to.ch);
    },
  };
  const keep = (create: (path: string, words: string) => Promise<TFile>, rest = {}) =>
    keepSelection(
      ...([
        { vault },
        editor,
        { create, isListed: () => true, isOpen: () => true, ...rest },
      ] as unknown as Parameters<typeof keepSelection>),
    );
  return { doc, vault, keep };
}

it("moves it to the inbox as that is written, beside a note of the same name", async () => {
  const { doc, vault, keep } = setUp("Rough. Buy figs. More.", [7, 16], ["Inbox"], ["buy Figs.md"]);
  const create = vi.fn(async () => new TFile());
  await keep(create);
  expect(create).toHaveBeenCalledWith("Inbox/Buy figs 1.md", "Buy figs.\n");
  expect(vault.createFolder).not.toHaveBeenCalled();
  expect(doc.text).toBe("Rough.  More.");
});

it("makes the inbox when there is none", async () => {
  const { vault, keep } = setUp("Buy figs", [0, 8], ["notes"]);
  await keep(async () => new TFile());
  expect(vault.createFolder).toHaveBeenCalledWith("inbox");
});

it("leaves the words where they are when the note can't be made, or when they changed meanwhile", async () => {
  const { doc, keep } = setUp("Buy figs", [0, 8], ["inbox"]);
  await expect(keep(() => Promise.reject(new Error("full")))).rejects.toThrow("full");
  expect(doc.text).toBe("Buy figs");
  const { moved } = await keep(async () => {
    doc.text = "Oh, Buy figs";
    return new TFile();
  });
  expect(moved).toBe(false);
  expect(doc.text).toBe("Oh, Buy figs");
});

it("takes nothing out of another note that its tab shows by then", async () => {
  const { doc, keep } = setUp("Buy figs", [0, 8], ["inbox"]);
  const { moved } = await keep(async () => new TFile(), { isOpen: () => false });
  expect(moved).toBe(false);
  expect(doc.text).toBe("Buy figs");
});

it("doesn't name it like a day of the journal", async () => {
  const { keep } = setUp("2026-12-30", [0, 10], ["inbox"]);
  const create = vi.fn(async (_path: string, _text: string) => new TFile());
  await keep(create, { isListed: (path: string) => path !== "inbox/2026-12-30.md" });
  expect(create.mock.calls[0]?.[0]).toBe("inbox/2026-12-30 1.md");
});

it.each([
  ["the indent of code", "\n    if ready:\n        go()\n", "    if ready:\n        go()\n"],
  ["a rule at the top, which is not properties", "---\nkibako: dish\n---", "\n---\nkibako: dish\n---\n"],
])("keeps %s", async (_what, words, text) => {
  const { keep } = setUp(words, [0, words.length], ["inbox"]);
  const create = vi.fn(async (_path: string, _text: string) => new TFile());
  await keep(create);
  expect(create.mock.calls[0]?.[1]).toBe(text);
});
