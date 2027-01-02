import { describe, expect, it } from "vitest";
import { changedRows, piecesOf } from "../src/utils/line-change.ts";
import { diff, hasUnseen, inWords, markedUp } from "../src/utils/marks.ts";

const both = (before: string, after: string) =>
  markedUp(before, after).map((piece) =>
    piece.is === "code"
      ? `${piece.language}: ${piece.before} > ${piece.after}`
      : `${piece.is}: ${piece.text}`,
  );

describe("what is different between two versions", () => {
  it("keeps every part of both, in order", () => {
    const [a, b] = ["abcabba", "cbabac"].map((text) => [...text]) as [string[], string[]];
    const runs = diff(a, b);
    const of = (not: string) => runs.flatMap(({ is, parts }) => (is === not ? [] : parts));
    expect(of("new")).toEqual(a);
    expect(of("gone")).toEqual(b);
    expect(runs.filter(({ is }) => is === "kept").flatMap(({ parts }) => parts)).toHaveLength(4);
  });

  it.each([
    ["a number", "- 1.5 bar", "- 1.2 bar", "- <del>1.5</del><ins>1.2</ins> bar"],
    [
      "words in a row, as one",
      "Tell me so now",
      "Tell him that now",
      "Tell <del>me so</del><ins>him that</ins> now",
    ],
    [
      "what comes at the end",
      "1. Bake.",
      "1. Bake. Cool.",
      "1. Bake.<ins> Cool.</ins>".replace("<ins> ", " <ins>"),
    ],
    [
      "a link, whole",
      "See [[Ann Lee]] today",
      "See [[Bo Lee]] today",
      "See <del>[[Ann Lee]]</del><ins>[[Bo Lee]]</ins> today",
    ],
    [
      "bold, whole",
      "The oven is **very hot** now",
      "The oven is **very cold** now",
      "The oven is <del>**very hot**</del><ins>**very cold**</ins> now",
    ],
    ["code, whole", "Run `a b` first", "Run `a c` first", "Run <del>`a b`</del><ins>`a c`</ins> first"],
  ])("word by word: %s", (_what, before, after, marked) => {
    expect(inWords(before, after)).toBe(marked);
  });

  it("not word by word when little is the same, or the line is another kind of line", () => {
    expect(inWords("- 1 cinnamon stick", "- 2 cloves")).toBeNull();
    expect(inWords("- [ ] Send the plan", "- [x] Send the plan")).toBeNull();
    expect(inWords("Plan", "## Plan")).toBeNull();
    // A step that only has another number.
    expect(inWords("2. Bake it", "3. Bake it")).toBe("3. Bake it");
  });

  it("marks whole lines after what starts them, so that a list stays one", () => {
    expect(both("- a\n- b cd\n- e", "- a\n- [ ] xy\n- e")).toEqual([
      "marked: - a\n- <del>b cd</del>\n- [ ] <ins>xy</ins>\n- e",
    ]);
    expect(both("## Old\nx", "x")).toEqual(["marked: ## <del>Old</del>\nx"]);
  });

  it("knows a line again that others were added under", () => {
    expect(both("Up to 1.5 bar.", "Up to 1.2 bar.\nClose it.")).toEqual([
      "marked: Up to <del>1.5</del><ins>1.2</ins> bar.\n<ins>Close it.</ins>",
    ]);
  });

  it("keeps code apart, as one block that is different inside", () => {
    expect(both("a\n```py\nx = 1\n```\nb", "a\n```py\nx = 2\n```\nb")).toEqual([
      "marked: a",
      "py: x = 1 > x = 2",
      "marked: b",
    ]);
    // Also when the words around it are other ones, and with its fences when those are.
    expect(both("Old.\n```py\nx\n```", "All.\nNew.\n```js\nx\ny\n```")).toEqual([
      "marked: <del>Old.</del>\n<ins>All.</ins>\n<ins>New.</ins>",
      "js: ```py\nx\n``` > ```js\nx\ny\n```",
    ]);
    expect(both("a", "a\n```py\nx\n```")).toEqual(["marked: a", "py:  > ```py\nx\n```"]);
  });

  it("shows tables and callouts whole: a tag inside them would be read as words", () => {
    const table = "| a | b |\n| - | - |\n| 1 | 2 |";
    expect(both("x", `x\n\n${table}`)).toEqual(["marked: x\n", `new: ${table}`]);
    expect(both("> [!note] A\n> b", "> [!note] A\n> c")).toEqual([
      "gone: > [!note] A\n> b",
      "new: > [!note] A\n> c",
    ]);
  });
});

it("knows when what is different can't all be seen once it is drawn", () => {
  const unseen = (before: string, after: string) => hasUnseen(before, after);
  expect(unseen("See [a](https://a.example).\nOne.", "See [a](https://a.example).\nTwo.")).toBe(false);
  expect(unseen("Costs $5 to $6.", "Costs $5 to $7.")).toBe(false);
  expect(unseen("Use `List<int>` here.", "Use `List<int>` there.")).toBe(false);
  expect(unseen("See [a](https://a.example).", "See [a](https://b.example).")).toBe(true);
  expect(unseen("[[Ann]]", "[[Bo|Ann]]")).toBe(true);
  expect(unseen("%%\nold\n%%", "%%\nnew\n%%")).toBe(true);
  // Code is shown as it is written, whatever a plugin makes of it.
  expect(unseen("```tasks\nold\n```", "```tasks\n<b>[a](b)\n```")).toBe(false);
  expect(unseen("One.", "> [!note]- One.\n> Two.")).toBe(true);
});

describe("lines that are different", () => {
  const shown = (before: string, after: string, brief?: boolean) =>
    changedRows(before, after, brief).map((row) => row && `${row.is} ${row.at} ${row.text}`);

  it("has each line of both once, and in little room only those around what is different", () => {
    const [before, after] = ["a\nb\nc\nd\ne\nf\nx", "a\nb\n1\nd\ne\nf\ny"];
    expect(shown(before, after)).toEqual([
      ...["kept 0 a", "kept 1 b", "gone 2 c", "new 2 1", "kept 3 d", "kept 4 e", "kept 5 f"],
      ...["gone 6 x", "new 6 y"],
    ]);
    expect(shown(`0\n${before}`, `0\n${after}\n`, true)[0]).toBe("kept 2 b");
    expect(shown("x\n1\n2\n3\n4\nx", "y\n1\n2\n3\n4\ny", true)).toEqual([
      ...["gone 0 x", "new 0 y", "kept 1 1", null, "kept 4 4", "gone 5 x", "new 5 y"],
    ]);
  });

  it("marks the words of a line that are other ones, over the colours it has", () => {
    const [gone, now] = changedRows("seen = old[i]", "seen = new[i]");
    expect([gone?.words, now?.words]).toEqual([[[7, 10]], [[7, 10]]]);
    const pieces = now ? piecesOf(now, [[0, 4, "name"]]) : [];
    expect(pieces.map(({ text, colour, isChanged }) => [text, colour, isChanged])).toEqual([
      ["seen", "name", false],
      [" = ", undefined, false],
      ["new", undefined, true],
      ["[i]", undefined, false],
    ]);
    expect(changedRows("one", "another thing")[0]?.words).toEqual([]);
  });
});
