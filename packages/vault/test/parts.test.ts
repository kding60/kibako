import { describe, expect, it } from "vitest";
import { partsOf, startOf } from "../src/parts.ts";

describe("partsOf", () => {
  it("is what stands under each heading, without the ones nobody has filled in", () => {
    const note = `---
mood: calm
---
# Tuesday

Up early.

## Plans
-
- [ ]

## Done:
Fired the kiln. %% not for the page %%

### The blue one
Cracked.
\`\`\`sh
# not a heading
\`\`\`
## Weather

---
## Learned
- [x] Dry it slower`;
    expect(partsOf(note)).toEqual([
      { heading: "Tuesday", text: "Up early." },
      {
        heading: "Done",
        text: "Fired the kiln. %% not for the page %%\n\n### The blue one\nCracked.\n```sh\n# not a heading\n```",
      },
      { heading: "Learned", text: "- [x] Dry it slower" },
    ]);
  });

  it("is one part without a heading for a note that has none, and nothing for an untouched one", () => {
    expect(partsOf("Slow Sunday.\r\n\r\n- Reglaze the bowl\r\n")).toEqual([
      { heading: null, text: "Slow Sunday.\n\n- Reglaze the bowl" },
    ]);
    expect(partsOf("## Plans\n## Done\n\n## Weather\n")).toEqual([]);
  });

  it("keeps the indent of a list's first line and a picture on its own", () => {
    expect(partsOf("## Done\n\n  - in\n    - further in\n## Seen\n![[heron.jpg]]")).toEqual([
      { heading: "Done", text: "  - in\n    - further in" },
      { heading: "Seen", text: "![[heron.jpg]]" },
    ]);
  });
});

it("a mark that is only written about hides nothing, and a comment over lines does", () => {
  expect(
    partsOf("## A\nThe mark is `%%` here, 50%% of it.\n## B\n%% open\n## C\nc").map((p) => p.heading),
  ).toEqual(["A", "C"]);
  const hidden = "## A\na\n%%\n## Not yet\nlater\n%%\n## B\n<!--\nhint\n-->\n";
  expect(partsOf(hidden)).toEqual([{ heading: "A", text: "a\n%%\n## Not yet\nlater\n%%" }]);
});

it("smaller headings nobody has filled in are left out too", () => {
  expect(partsOf("## Work\n### Morning\n\n### Evening\n- [ ]\n")).toEqual([]);
  expect(partsOf("## Work\n### Morning\n#### Post\nLetters.\n### Evening\n\n## Home\nx")).toEqual([
    { heading: "Work", text: "### Morning\n#### Post\nLetters." },
    { heading: "Home", text: "x" },
  ]);
});

describe("startOf", () => {
  it("ends after a whole line and says there is more", () => {
    expect(startOf("one\ntwo\nthree", { lines: 2, letters: 99 })).toEqual({ text: "one\ntwo", cut: true });
    expect(startOf("one\ntwo", { lines: 2, letters: 6 })).toEqual({ text: "one\ntwo", cut: false });
    expect(startOf("one\ntwo", { lines: 9, letters: 5 })).toEqual({ text: "one", cut: true });
  });

  it("ends a long first line between words, outside links and with its marks closed", () => {
    const start = (text: string, letters: number) => startOf(text, { lines: 9, letters }).text;
    expect(start("Rode to the coast and back", 14)).toBe("Rode to the…");
    expect(start("Rode with [[Hannah Moore|Hannah]] today", 20)).toBe("Rode with…");
    expect(start("Read [the long piece](https://example.com) twice", 24)).toBe("Read…");
    expect(start("It was **very cold and wet** out", 17)).toBe("It was **very**…");
  });

  it("never ends inside a block of code", () => {
    const text = "Fixed it:\n```sh\ntar -x\nls\n```\nDone";
    expect(startOf(text, { lines: 3, letters: 999 })).toEqual({ text: "Fixed it:", cut: true });
    const code = text.slice(text.indexOf("`"));
    expect(startOf(code, { lines: 2, letters: 999 })).toEqual({ text: "```sh\ntar -x\n```", cut: true });
    expect(startOf(text, { lines: 5, letters: 999 }).text).toBe("Fixed it:\n```sh\ntar -x\nls\n```");
  });
});
