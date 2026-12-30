import { describe, expect, it } from "vitest";
import { parseNote } from "../src/note.ts";
import { parseTypeFile, type VaultType } from "../src/type-file.ts";
import { setSection } from "../src/write-section.ts";

const type = parseTypeFile(
  "dish",
  "```yaml\nname: Dishes\nfolder: dishes\nfields:\n  score: rating\nsections:\n  About: text\n  Needs: checklist\n  Method: { type: steps, also: [Steps] }\n  To do: tasks\n  Made: log\n```",
).type as VaultType;
const TOP = "---\nkibako: dish\n---\n";
const read = (text: string) => parseNote(type, text, { fileName: "Pie" });
/** Writes over what the page shows for a field, under the heading that is there. */
const write = (text: string, field: string, words: string) => {
  const was = read(text).source[`data.${field}`] ?? "";
  const heading = field.startsWith("extra") ? undefined : /^## .*(?=\n)/.exec(was)?.[0];
  return setSection(type, text, field, was, heading ? `${heading}\n${words}` : words);
};

describe("setSection", () => {
  it.each([
    [
      "words",
      "about",
      `${TOP}## About\nOld **one**.\n\n## Needs\n- a\n`,
      "New.\n\nMore.",
      `${TOP}## About\nNew.\n\nMore.\n\n## Needs\n- a\n`,
    ],
    ["the last section", "about", `${TOP}## About\nOld`, "New", `${TOP}## About\nNew`],
    [
      "an empty section",
      "about",
      `${TOP}## About\n\n## Needs\n- a`,
      "New",
      `${TOP}## About\nNew\n\n## Needs\n- a`,
    ],
    [
      "an empty section with no room",
      "about",
      `${TOP}## About\n## Needs\n- a`,
      "New",
      `${TOP}## About\nNew\n\n## Needs\n- a`,
    ],
    ["an empty section at the end", "about", `${TOP}## About`, "New", `${TOP}## About\nNew`],
    [
      "the item a new note has",
      "needs",
      `${TOP}## Needs\n- \n\n## Method\n1. x\n`,
      "- a\n- b\n- ",
      `${TOP}## Needs\n- a\n- b\n\n## Method\n1. x\n`,
    ],
    [
      "nothing at all",
      "about",
      `${TOP}## About\nOld\n\n## Needs\n- a\n`,
      "\n ",
      `${TOP}## About\n\n## Needs\n- a\n`,
    ],
    [
      "a line without its bullet",
      "needs",
      `${TOP}## Needs\n- a\n`,
      "- a\nb\n* c",
      `${TOP}## Needs\n- a\n- b\n* c\n`,
    ],
    [
      "a task without its box",
      "to_do",
      `${TOP}## To do\n- old\n`,
      "- old\n- new\nnewer",
      `${TOP}## To do\n- old\n- [ ] new\n- [ ] newer\n`,
    ],
    [
      "steps, counted again",
      "method",
      `${TOP}## Steps\n1. a\n2. b\n`,
      "1. a\n2. new\n2. b\nlast",
      `${TOP}## Steps\n1. a\n2. new\n3. b\n4. last\n`,
    ],
    [
      "steps counted their own way",
      "method",
      `${TOP}## Method\n1. a\n1. b\n`,
      "1. a\n1. b\n1. c",
      `${TOP}## Method\n1. a\n1. b\n1. c\n`,
    ],
    [
      "a section it has not",
      "needs",
      `${TOP}## About\nx\n\n## Method\n1. y\n`,
      "- a\n- b",
      `${TOP}## About\nx\n\n## Needs\n- a\n- b\n\n## Method\n1. y\n`,
    ],
    [
      "their own heading and words",
      "extra_0",
      `${TOP}## Mine\nx\n\n## About\ny\n`,
      "## Ours\nz",
      `${TOP}## Ours\nz\n\n## About\ny\n`,
    ],
    [
      "taking away their own heading",
      "extra_0",
      `${TOP}## About\ny\n\n## Mine\nx\n\n## Needs\n- a\n`,
      "",
      `${TOP}## About\ny\n\n## Needs\n- a\n`,
    ],
    [
      "what stands before the headings",
      "extra_0",
      `${TOP}# Pie\n\nHello.\n\n## About\ny\n`,
      "Hi.",
      `${TOP}# Pie\n\nHi.\n\n## About\ny\n`,
    ],
    [
      "a new heading at the end",
      "new",
      `${TOP}## About\ny\n`,
      "## Mine\nx",
      `${TOP}## About\ny\n\n## Mine\nx\n`,
    ],
    [
      "one more heading in the middle",
      "about",
      `${TOP}## About\ny\n\n## Needs\n- a\n`,
      "y\n\n## Mine\nx",
      `${TOP}## About\ny\n\n## Mine\nx\n\n## Needs\n- a\n`,
    ],
  ])("writes %s", (_what, field, text, words, after) => {
    expect(write(text, field, words)).toMatchObject({ ok: true, text: after });
    const windows = (t: string) => t.replaceAll("\n", "\r\n");
    expect(write(windows(text), field, words)).toMatchObject({ ok: true, text: windows(after) });
  });

  it("shows, and changes, a list it could not read as it is written", () => {
    const text = `${TOP}## Needs\nSome words\n- a\n`;
    expect(read(text).source["data.needs_text"]).toBe("## Needs\nSome words\n- a");
    expect(write(text, "needs_text", "Other words\n- a")).toMatchObject({
      ok: true,
      text: `${TOP}## Needs\nOther words\n- a\n`,
    });
  });

  it("writes nothing over what somebody else wrote meanwhile", () => {
    const text = `${TOP}## About\nTheirs\n`;
    expect(setSection(type, text, "about", "Old", "Mine")).toMatchObject({
      ok: false,
      now: { field: "about", words: "Theirs" },
    });
    expect(setSection(type, text, "about", "", "Mine")).toMatchObject({
      ok: false,
      now: { field: "about", words: "Theirs" },
    });
  });

  it("finds words of the person's own after others came before them", () => {
    const text = `${TOP}First.\n\n## Mine\nx\n`;
    expect(setSection(type, text, "extra_0", "## Mine\nx", "## Mine\ny")).toMatchObject({
      ok: true,
      text: `${TOP}First.\n\n## Mine\ny\n`,
    });
  });

  it("goes on from what it wrote, whatever that became", () => {
    let text = `${TOP}## About\ny\n\n## Needs\n- a\n`;
    let at = { field: "new", words: "" };
    const save = (words: string) => {
      const result = setSection(type, text, at.field, at.words, words);
      if (!result.ok) throw new Error(result.message);
      text = result.text;
      at = result;
    };
    save("## Mi");
    save("## Mine\nx");
    save("## Mine\nx\n\n## More\nz");
    save("## Mine\nx\n\n## More\nz z\n\n## Most");
    expect(text).toBe(`${TOP}## About\ny\n\n## Needs\n- a\n\n## Mine\nx\n\n## More\nz z\n\n## Most\n`);
    save("");
    save("## Again");
    expect(text).toBe(`${TOP}## About\ny\n\n## Needs\n- a\n\n## Again\n`);
    at = { field: "about", words: "y" };
    save("y\n\n## Between\nq");
    save("y y\n\n## Between\nq q");
    save("");
    save("w");
    expect(text).toBe(`${TOP}## About\nw\n\n## Needs\n- a\n\n## Again\n`);
    at = { field: "method", words: "" };
    save("a");
    save("1. a\nb");
    expect(text).toContain("## Again\n\n## Method\n1. a\n2. b\n");
  });

  it("says what stands there now, by its heading and never by its number", () => {
    const now = (text: string, field: string, was: string) => {
      const result = setSection(type, text, field, was, "Mine");
      return result.ok ? null : result.now;
    };
    expect(now(`${TOP}## About\nTheirs\n`, "about", "Old")).toEqual({ field: "about", words: "Theirs" });
    expect(now(TOP, "about", "Old")).toEqual({ field: "about", words: "" });
    expect(now(`${TOP}## Other\nprecious\n`, "extra_0", "## Mine\nfoo")).toEqual({ field: "new", words: "" });
    expect(now(`${TOP}## Other\np\n\n## Mine\nbar\n`, "extra_0", "## Mine\nfoo")).toEqual({
      field: "extra_1",
      words: "## Mine\nbar",
    });
    expect(now(`${TOP}## About\ny\n\n## Tides\nHigh\n`, "about", "x\n\n## Tides\nHigh")).toEqual({
      field: "about",
      words: "y\n\n## Tides\nHigh",
    });
  });

  it("goes on from a heading that turned out to be the type's", () => {
    let at = { text: `${TOP}## About\nx\n`, field: "new", words: "" };
    for (const words of ["## Steps\n1. mix", "## Steps\n1. mix\n2. bake"]) {
      const result = setSection(type, at.text, at.field, at.words, words);
      expect(result).toMatchObject({ ok: true, field: "method", words });
      if (result.ok) at = result;
    }
    expect(at.text).toBe(`${TOP}## About\nx\n\n## Steps\n1. mix\n2. bake\n`);
  });

  it("gives a section of the type another heading, and its own again", () => {
    let at = { text: `${TOP}## Needs\n- a\n\n## About\nx\n`, field: "about", words: "## About\nx" };
    const fields = ["## Abou\nx", "## Story\nx", "## About\nx y"].map((words) => {
      const result = setSection(type, at.text, at.field, at.words, words);
      if (!result.ok) throw new Error(result.message);
      at = result;
      return result.field;
    });
    expect(fields).toEqual(["extra_0", "extra_0", "about"]);
    expect(at.text).toBe(`${TOP}## Needs\n- a\n\n## About\nx y\n`);
  });

  it("gives a list another heading, and its own again", () => {
    let at = { text: `${TOP}## Needs\n- a\n\n## About\nx\n`, field: "needs", words: "## Needs\n- a" };
    const fields = ["## Need it\n- a\nb", "## Needs\n- a\nb", "## Needs\n- a\n- b\nc"].map((words) => {
      const result = setSection(type, at.text, at.field, at.words, words);
      if (!result.ok) throw new Error(result.message);
      at = result;
      return result.field;
    });
    expect(fields).toEqual(["extra_0", "needs", "needs"]);
    expect(at.text).toBe(`${TOP}## Needs\n- a\n- b\n- c\n\n## About\nx\n`);
  });

  /** Saves one after another, as while the person pauses. */
  const saved = (text: string, field: string, ...saves: string[]) => {
    let at = { text, field, words: read(text).source[`data.${field}`] ?? "" };
    for (const words of saves) {
      const result = setSection(type, at.text, at.field, at.words, words);
      if (!result.ok) throw new Error(result.message);
      at = result;
    }
    return at.text;
  };

  it("goes on in a list whose only item was cleared", () =>
    expect(
      saved(`${TOP}## Needs\n\n- a\n\n## About\nx\n`, "needs", "## Needs\n\n- ", "## Needs\n\n- b"),
    ).toBe(`${TOP}## Needs\n\n- b\n\n## About\nx\n`));

  it("goes on in a list it could not read under another of the type's headings", () =>
    expect(saved(`${TOP}## Needs\nw\n- a\n`, "needs_text", "## About\nw\n- a", "## About\nw\n- ab")).toBe(
      `${TOP}## About\nw\n- ab\n`,
    ));

  it("makes items only of what is under the heading of a list", () => {
    const text = `${TOP}## Needs\n- a\n`;
    expect(saved(text, "needs", "## Notes\nPlain words.")).toBe(`${TOP}## Notes\nPlain words.\n`);
    expect(saved(text, "needs", "## Needs\n- a\nb\n\n## Mine\nwords")).toBe(
      `${TOP}## Needs\n- a\n- b\n\n## Mine\nwords\n`,
    );
  });

  it("makes no items under a heading that is there twice, where it is only the person's own", () => {
    const text = `${TOP}## Needs\n- a\n\n## Made\n- 2026-12-01: b\n\n## About\nx\n`;
    const words = "## About\nx\n\n## Needs\nplain\n\n## Made\n- 2026-12-02:";
    expect(saved(text, "about", words)).toBe(text.replace("## About\nx", words));
    expect(saved(`${TOP}## Needs\n- a\n`, "needs", "## Needs\n- a\nb\n\n## Needs\nplain")).toBe(
      `${TOP}## Needs\n- a\n- b\n\n## Needs\nplain\n`,
    );
  });

  it("adds a section that says the same as the next one", () => {
    const text = `${TOP}## Needs\n- a\n`;
    expect(setSection(type, text, "about", "", "- a")).toMatchObject({ ok: true, field: "about" });
  });

  it("makes no item of a heading that lost its mark", () => {
    const text = `${TOP}## About\nx\n\n## Needs\n- a\n`;
    expect(setSection(type, text, "needs", "## Needs\n- a", "Needs\n- a")).toMatchObject({
      ok: false,
      message: expect.stringContaining("Start this with a heading"),
    });
  });

  it("asks for a heading when the type's was taken away", () => {
    const text = `${TOP}## Needs\n- a\n\n## About\nx\n`;
    expect(setSection(type, text, "about", "## About\nx", "x")).toMatchObject({
      ok: false,
      message: expect.stringContaining("Start this with a heading"),
    });
    expect(setSection(type, text, "about", "## About\nx", "")).toMatchObject({
      ok: true,
      text: `${TOP}## Needs\n- a\n`,
    });
  });

  it("goes on from a title typed above the first words", () => {
    let at = { text: `${TOP}Hello\n`, field: "extra_0", words: "Hello" };
    for (const words of ["# Big\nHello", "# Big\nHello more"]) {
      const result = setSection(type, at.text, at.field, at.words, words);
      if (result.ok) at = result;
    }
    expect(at.text).toBe(`${TOP}# Big\nHello more\n`);
  });

  it("leaves out a day nobody wrote on", () => {
    const text = `${TOP}## Made\n- 2026-12-01: ok\n`;
    expect(write(text, "made", "- 2026-12-01: ok\n- 2026-12-25: ")).toMatchObject({ ok: true, text });
  });

  it("keeps indents, boxes and numbers that are written their own way", () => {
    const nested = `${TOP}## About\n  - a\n  - b\n`;
    expect(write(nested, "about", "  - a\n  - b\n  - c")).toMatchObject({
      text: `${TOP}## About\n  - a\n  - b\n  - c\n`,
    });
    expect(write(`${TOP}## To do\n-  [ ] buy\n`, "to_do", "-  [ ] buy milk")).toMatchObject({
      text: `${TOP}## To do\n-  [ ] buy milk\n`,
    });
    expect(write(`${TOP}## Method\n12. bake\n`, "method", "12. bake\n13. eat")).toMatchObject({
      text: `${TOP}## Method\n12. bake\n13. eat\n`,
    });
  });

  it("says that words of one's own need a heading", () => {
    expect(setSection(type, `${TOP}## About\nx\n`, "new", "", "Loose words")).toMatchObject({
      ok: false,
      message: expect.stringContaining("Start this with a heading"),
    });
  });

  it("refuses code nobody closed and a heading that is there already", () => {
    const text = `${TOP}## About\nx\n\n## Needs\n- a\n`;
    expect(write(text, "about", "```\ncode").ok).toBe(false);
    expect(write(text, "about", "x\n\n## Needs\n- b").ok).toBe(false);
  });

  it("leaves the file alone when nothing was changed", () => {
    const text = `${TOP}## About\n\n\n  x  \n\n\n## Needs\n-   a\n\n\n`;
    for (const [field, words] of Object.entries(read(text).source))
      expect(setSection(type, text, field.slice(5), words, `${words}\n`)).toMatchObject({ ok: true, text });
  });

  it("keeps every other line, whatever is written where", () => {
    const parts = [
      "## About\nx\n",
      "## Needs\n- a\n- b\n",
      "## Mine\n",
      "## Method\n\n1. c\n",
      "Hello.\n",
      "\n",
      "## To do\n- [ ] d\n",
    ];
    let seed = 7;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let run = 0; run < 400; run++) {
      const text = TOP + Array.from({ length: 1 + next(5) }, () => parts[next(parts.length)]).join("");
      const { source } = read(text);
      for (const [ref, was] of Object.entries(source)) {
        const field = ref.slice(5);
        const result = setSection(
          type,
          text,
          field,
          was,
          next(2) ? "" : was.startsWith("## ") || field.startsWith("extra") ? "## Q\nq" : "- q",
        );
        if (!result.ok) throw new Error(`${JSON.stringify(text)} ${field}: ${result.message}`);
        const rest = (t: string) =>
          t.split("\n").filter((l) => l.trim() !== "" && !was.split("\n").includes(l));
        expect(rest(result.text).filter((l) => !/^(?:## Q|q|(?:-|1\.) (?:\[ \] )?q)$/.test(l))).toEqual(
          rest(text),
        );
      }
    }
  });
});
