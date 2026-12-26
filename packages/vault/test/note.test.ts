import { describe, expect, it } from "vitest";
import {
  firstLine,
  firstWords,
  newNoteText,
  noteTypeOf,
  parseNote,
  setArchived,
  setLogDay,
  setNoteType,
  setProperty,
  setTaskDone,
  setTaskDue,
  setTitle,
  wordsAround,
} from "../src/index.ts";
import { typeFile, typeOf } from "./helpers.ts";

const recipe = typeOf("recipe");
const person = typeOf("person");

const PAD_THAI = `---
kibako: recipe
title: Weeknight pad thai
cuisine: thai
tags: [weeknight, noodles]
servings: 2
prep_time: 15
cook_time: 1h 10m
rating: 4
created: 2026-02-20
photo: "[[pad thai.jpg]]"
---
# Weeknight pad thai

From **Mum's** notebook.

## Ingredients
- 200 g rice noodles (soaked)
- 2 eggs
- 1 1/2 tbsp fish sauce
- ½ tsp chilli flakes
- 1–2 limes
- salt

## Directions
1. Soak the noodles, then drain.
2. Toss with the **sauce**
   until coated.

## My tweaks
- Half the sugar

## Shopping
Any big supermarket has [[tamarind]].
`;

const parse = (text: string, type = recipe) =>
  parseNote(type, text, {
    fileName: "File name",
    resolveImage: (t) =>
      t.includes("missing") ? null : { src: "/media/00000000-0000-4000-8000-000000000001" },
  });
const said = (text: string, type = recipe) =>
  parse(text, type).problems.map((p) => `${p.line}: ${p.message}`);
const note = (properties: string, body = "## Ingredients\n- salt\n\n## Method\n1. Eat.") =>
  `---\nkibako: recipe\n${properties}${properties ? "\n" : ""}---\n${body}\n`;

describe("a recipe note", () => {
  const { data, detail, problems, title } = parse(PAD_THAI);

  it("reads properties and sections", () => {
    expect(problems).toEqual([]);
    expect(title).toBe("Weeknight pad thai");
    expect(data).toMatchObject({ cuisine: "thai", servings: 2, prep_time: 15, cook_time: 70, rating: 4 });
    expect(data.ingredients).toEqual([
      { item: "rice noodles", quantity: 200, unit: "g", note: "soaked" },
      { item: "eggs", quantity: 2 },
      { item: "fish sauce", quantity: 1.5, unit: "tbsp" },
      { item: "chilli flakes", quantity: 0.5, unit: "tsp" },
      { item: "1–2 limes" },
      { item: "salt" },
    ]);
    expect(data.method).toEqual(["Soak the noodles, then drain.", "Toss with the sauce until coated."]);
    expect(data.photo).toMatchObject({ alt: "Weeknight pad thai" });
  });

  it("shows text the type does not name: the introduction first, other sections last", () => {
    expect(data.extra_0).toBe("From **Mum's** notebook.");
    expect(detail.main[0]).toMatchObject({ type: "markdown", field: "data.extra_0" });
    expect(detail.main.at(-1)).toMatchObject({ type: "markdown", title: "Shopping" });
    // The type itself is shared between notes and must not change.
    expect(recipe.view.detail.main.map((b) => "title" in b && b.title)).toEqual([
      "Method",
      "My tweaks",
      "Planned",
      "Cooked",
    ]);
  });
});

describe("notes are never half shown", () => {
  it("a list with sub-headings is reported and shown as written", () => {
    const text = note("", "## Ingredients\n### Sauce\n- soy\n\n## Method\n1. Eat.");
    const { data, detail } = parse(text);
    expect(said(text)).toEqual([
      "5: Ingredients: write one flat list, with no sub-headings, nested bullets or paragraphs",
    ]);
    expect(data.ingredients_text).toBe("### Sauce\n- soy");
    expect(detail.sidebar?.[0]).toMatchObject({ type: "markdown", title: "Ingredients" });
  });

  it("## inside a code fence is not a section", () => {
    const { data } = parse(
      note("", "## Ingredients\n- salt\n\n## Method\n1. Eat.\n\n## Card\n```\n## Method\n```"),
    );
    expect(data.extra_0).toBe("```\n## Method\n```");
  });
});

describe("problems name the line and what to do", () => {
  it.each([
    ["out of range", note("rating: 9"), "3: rating: "],
    ["wrong kind", note("servings: two"), "3: servings: "],
    ["near miss", note("cook-time: 5"), '3: "cook-time" is not read; did you mean "cook_time"?'],
    ["missing image", note("photo: missing.jpg"), '3: photo: there is no image "missing.jpg" in the vault'],
    ["missing section", note("", "## Method\n1. Eat."), '1: Needs a "## Ingredients" section'],
    [
      "heading near miss",
      note("", "## Ingredient\n- salt\n\n## Method\n1. Eat."),
      'did you mean "## Ingredients"?',
    ],
    [
      "twice",
      note("", "## Ingredients\n- salt\n\n## Ingredients\n- pepper\n\n## Method\n1. Eat."),
      '7: "## Ingredients" appears twice',
    ],
    ["bad yaml", note("tags: [a"), "Properties: "],
    ["a tag Obsidian rejects", note("tags: [quick, air fryer]"), 'write "air-fryer"'],
  ])("%s", (_name, text, expected) => {
    expect(said(text).join("\n")).toContain(expected);
  });

  it("leaves unknown and empty properties alone", () => {
    expect(said(note("aliases: [x]\nsource:\ncssclasses: wide\nrating:"))).toEqual([]);
  });

  it("drops a value that failed, so the views never see it", () => {
    expect(parse(note("rating: 9")).data).not.toHaveProperty("rating");
  });
});

const SARAH = `---\r
kibako: person\r
birthday: --04-12\r
dietary: no shellfish, vegetarian\r
---\r
## Things I said I'd do\r
- [ ] Send the training plan (due 2026-12-28)\r
- [x] Return the book\r
\r
## Conversations\r
- 2026-12-01: Lunch in town (in person)\r
- 2026-11-02 - She got the job (finally)\r
`;

describe("a person note", () => {
  it("reads tasks, the log and a birthday without a year, and is named after its file", () => {
    const { data, problems, title } = parse(SARAH, person);
    expect(problems).toEqual([]);
    expect(title).toBe("File name");
    expect(data.dietary).toEqual(["no shellfish", "vegetarian"]);
    expect(data.things_i_said_i_d_do).toEqual([
      { what: "Send the training plan", done: false, due: "2026-12-28" },
      { what: "Return the book", done: true },
    ]);
    expect(data.conversations).toEqual([
      { date: "2026-12-01", what: "Lunch in town", how: "in_person" },
      { date: "2026-11-02", what: "She got the job (finally)" },
    ]);
  });

  it("asks for a checkbox, a real date and dated log entries", () => {
    const text =
      "---\nkibako: person\n---\n## Gift ideas\n- scarf\n- [ ] book (due soon)\n\n## Conversations\n- lunch\n";
    expect(said(text, person)).toEqual([
      '5: Gift ideas: start each item with "- [ ]"',
      '6: Gift ideas: "soon" is not a date; write (due YYYY-MM-DD)',
      '9: Conversations: start each entry with a date, e.g. "- 2026-12-01: Lunch in town"',
    ]);
  });
});

describe("writes change one line", () => {
  const key = "things_i_said_i_d_do";

  it("ticks a task and keeps everything else, line endings included", () => {
    const res = setTaskDone(person, SARAH, key, 0, "Send the training plan", true);
    expect(res).toEqual({ ok: true, text: SARAH.replace("- [ ] Send", "- [x] Send") });
    if (res.ok)
      expect(setTaskDone(person, res.text, key, 0, "Send the training plan", false)).toEqual({
        ok: true,
        text: SARAH,
      });
  });

  it("refuses when the line now holds another task", () => {
    expect(setTaskDone(person, SARAH, key, 1, "Send the training plan", true).ok).toBe(false);
    expect(setTaskDone(person, SARAH, key, 7, "Send the training plan", true).ok).toBe(false);
  });
});

describe("setLogDay", () => {
  const DAY = "2026-12-25";
  const set = (body: string, on: boolean) => setLogDay(recipe, note("", body), "cooked", DAY, on);
  const MADE = "## Ingredients\n- salt\n\n## Method\n1. Eat.";

  it.each([
    ["no heading yet", MADE, `${MADE}\n\n## Cooked\n- ${DAY}`],
    ["the empty item of a new note", `${MADE}\n\n## Cooked\n- `, `${MADE}\n\n## Cooked\n- ${DAY}`],
    [
      "after the others, words and all",
      `${MADE}\n\n## Cooked\n- 2026-11-05: With older kimchi`,
      `${MADE}\n\n## Cooked\n- 2026-11-05: With older kimchi\n- ${DAY}`,
    ],
  ])("adds today: %s", (_what, before, after) => {
    expect(set(before, true)).toEqual({ ok: true, text: note("", after) });
    expect(said(note("", after))).toEqual([]);
  });

  it("takes back only a line that is nothing but the day", () => {
    const line = `${MADE}\n\n## Cooked\n- 2026-11-05\n- ${DAY}`;
    expect(set(line, false)).toEqual({ ok: true, text: note("", `${MADE}\n\n## Cooked\n- 2026-11-05`) });
    expect(set(`${line}: Too salty`, false).ok).toBe(false);
    // Not words, but the person's all the same.
    for (const own of [": ![](pho.jpg)", "\n  ![[pho.jpg]]"]) expect(set(line + own, false).ok).toBe(false);
    expect(set(line.replace(`- ${DAY}`, `- [[${DAY}]]`), false).ok).toBe(false);
  });

  it("refuses a section written in another way, and a log whose days are not counted", () => {
    expect(set(`${MADE}\n\n## Cooked\nTwice so far.`, true).ok).toBe(false);
    expect(setLogDay(person, SARAH, "conversations", DAY, true).ok).toBe(false);
    expect(said("---\nkibako: person\n---\n## Conversations\n- 2026-12-01\n", person)).toHaveLength(1);
  });
});

describe("setTaskDue", () => {
  const problem = typeOf("problem");
  const TOP = "---\nkibako: problem\n---\n";
  const add = (text: string) => setTaskDue(problem, text, "review", "Do it again", "2026-12-27");
  const AGAIN = "- [ ] Do it again (due 2026-12-27)";

  it.each([
    ["no sections yet", "", `## Review\n${AGAIN}\n`],
    [
      "before what the type has after it",
      "## Slips\n- x\n\n## Attempts\n- 2026-12-01: ok\n",
      `## Slips\n- x\n\n## Review\n${AGAIN}\n\n## Attempts\n- 2026-12-01: ok\n`,
    ],
    ["at the end, with no line after it", "## Slips\n- x", `## Slips\n- x\n\n## Review\n${AGAIN}`],
    ["an empty heading", "## Review\n\n## Attempts\n", `## Review\n${AGAIN}\n\n## Attempts\n`],
    [
      "the empty box of a new note",
      "## Review\n- [ ] \n\n## Attempts\n- \n",
      `## Review\n${AGAIN}\n\n## Attempts\n- \n`,
    ],
    [
      "after the ones that are there",
      "## Review\n- [x] Do it again (due 2026-12-01)\n  slowly\n\nx".replace("\n\nx", "\n"),
      `## Review\n- [x] Do it again (due 2026-12-01)\n  slowly\n${AGAIN}\n`,
    ],
  ])("adds a task: %s", (_what, before, after) => {
    expect(add(TOP + before)).toEqual({ ok: true, text: TOP + after });
    const windows = (text: string) => text.replaceAll("\n", "\r\n");
    expect(add(windows(TOP + before))).toEqual({ ok: true, text: windows(TOP + after) });
  });

  it.each([
    ["- [ ] Do it again (due 2026-12-01)", "- [ ] Do it again (due 2026-12-27)"],
    ["- [ ] Do it again 📅 2026-12-01", "- [ ] Do it again 📅 2026-12-27"],
    ["- [ ] Do it again", "- [ ] Do it again (due 2026-12-27)"],
    ["- [ ] Do it again (due soon)", "- [ ] Do it again (due 2026-12-27)"],
  ])("moves one: %s", (before, after) => {
    const text = (line: string) => `${TOP}## Review\n- [x] First\n${line}\n\n## Attempts\n`;
    expect(setTaskDue(problem, text(before), "review", "Do it again", "2026-12-27", 1)).toEqual({
      ok: true,
      text: text(after),
    });
  });

  it("takes one away, and only its line", () => {
    const text = `${TOP}## Review\n- [x] First\n${AGAIN}`;
    expect(setTaskDue(problem, text, "review", "Do it again", null, 1)).toEqual({
      ok: true,
      text: `${TOP}## Review\n- [x] First`,
    });
  });

  it.each([
    ["words among the tasks", `${TOP}## Review\nSoon.\n`],
    ["tasks under a task", `${TOP}## Review\n- [ ] A\n  - [ ] B\n`],
    ["code nobody closed", `${TOP}## Approaches\n\`\`\`python\nx = 1\n`],
  ])("refuses what it could not read back: %s", (_what, text) => {
    expect(add(text).ok).toBe(false);
  });

  it("refuses another task, a day that is none, and a section of another kind", () => {
    const text = `${TOP}## Review\n${AGAIN}\n`;
    expect(setTaskDue(problem, text, "review", "Something else", "2026-12-28", 0).ok).toBe(false);
    expect(setTaskDue(problem, text, "review", "Do it again", "2026-02-30", 0).ok).toBe(false);
    expect(setTaskDue(problem, text, "review", "Do it again", null).ok).toBe(false);
    expect(setTaskDue(problem, text, "slips", "Do it again", "2026-12-28").ok).toBe(false);
  });
});

describe("setProperty", () => {
  const card = typeOf(
    "flash",
    typeFile(
      "name: Cards\nfolder: cards\nfields:\n  known: { type: rating, practice: true }\n  score: rating\n  status: { type: choice, options: [to do, didn't work, 'no', 'a: b #1', '[[Bristol]]'] }\n  level: { type: choice, options: [easy, hard], required: true }\n  met: { type: date, yearly: true }\n  words: text\n  many: list\n  tags: list\n  size: number\n  took: minutes\n  site: link\n  photo: image",
    ),
  );
  const flash = (properties: string) => `---\nkibako: flash\n${properties}\n---\nWords\n`;

  it("sets a checkbox, adding it when it is not there", () => {
    const text = note("rating: 4");
    const added = setProperty(recipe, text, "bookmarked", true);
    expect(added).toEqual({ ok: true, text: text.replace("rating: 4\n", "rating: 4\nbookmarked: true\n") });
    if (added.ok)
      expect(setProperty(recipe, added.text, "bookmarked", false)).toEqual({
        ok: true,
        text: added.text.replace("true", "false"),
      });
    expect(setProperty(recipe, "no properties", "bookmarked", true).ok).toBe(false);
    expect(setProperty(recipe, note("bookmarked: maybe"), "bookmarked", true)).toEqual({
      ok: true,
      text: note("bookmarked: true"),
    });
  });

  it.each([
    ["known: 2 # after a week", 4, "known: 4 # after a week"],
    ["known:", 1, "known: 1"],
    ["known: 5", null, "known:"],
    ["score: 3", 2, "score: 3\nknown: 2"],
    // Its stars are there to press whatever it says.
    ["known: 7", 4, "known: 4"],
  ])("a practice rating: %j set to %j", (before, value, after) => {
    expect(setProperty(card, flash(before), "known", value)).toEqual({ ok: true, text: flash(after) });
  });

  it.each([
    ["score", "score: 3.5 # good", 5, "score: 5 # good"],
    ["status", "status: to do", "didn't work", "status: didn't work"],
    ["status", "status:", "to do", "status: to do"],
    ["status", "status: # not yet", "to do", "status: to do # not yet"],
    ["status", "status: to do    # lined up", "no", 'status: "no"    # lined up'],
    ["status", "status: []", "to do", "status: to do"],
    ["status", 'status: "a: b #1" # mine', "to do", "status: to do # mine"],
    ["status", "status: 'to do'", "no", 'status: "no"'],
    ["status", "score: 3", "a: b #1", 'score: 3\nstatus: "a: b #1"'],
    ["status", "status: to do", null, "status:"],
    ["level", "level: easy", "hard", "level: hard"],
    ["met", "met: 2026-01-05", "--02-29", "met: --02-29"],
    ["met", "score: 3", "2026-12-25", "score: 3\nmet: 2026-12-25"],
    ["met", "met: --01-05 # a guess", null, "met: # a guess"],
    ["words", "words: a # b", "c: d #e", 'words: "c: d #e" # b'],
    ["words", 'words: "[[Bath]]"', "Bath", "words: Bath"],
    ["words", "score: 3", "12", 'score: 3\nwords: "12"'],
    ["photo", "photo: [[a.jpg]] # mine", "[[b c.jpg]]", 'photo: "[[b c.jpg]]" # mine'],
    ["photo", "score: 3", null, "score: 3\nphoto:"],
    ["size", "size: 3 # g", 2.5, "size: 2.5 # g"],
    ["took", "took: 1h 30m", 45, "took: 45"],
    ["site", "site:", "https://a.example/b?c=d#e", "site: https://a.example/b?c=d#e"],
    ["many", "many:\n  - a # one\n  - 'b'", ["b", "c, d", "a"], "many:\n  - 'b'\n  - \"c, d\"\n  - a # one"],
    ["many", "many:\n- a\nscore: 3", ["a", "b"], "many:\n- a\n- b\nscore: 3"],
    ["many", "many: [a, 'b #1'] # two", ["a", "x, y"], 'many: [a, "x, y"] # two'],
    ["many", "many: a, b", ["a", "c"], "many:\n  - a\n  - c"],
    ["many", "score: 3", ["a"], "score: 3\nmany:\n  - a"],
    ["many", "many: # who\n  - a", null, "many: # who"],
    ["many", "many: ['b #1'] # two", null, "many: # two"],
  ])("sets %s on the page: %j to %j", (key, before, value, after) => {
    const set = setProperty(card, flash(before), key, value);
    expect(set).toEqual({ ok: true, text: flash(after) });
    if (set.ok && key !== "photo")
      expect(parseNote(card, set.text, { fileName: "" }).data[key]).toEqual(value ?? undefined);
  });

  it.each([
    ["size", "2,5", "size: 2.5"],
    ["size", "1,200", "size: 1200"],
    ["took", "1h 30", "took: 90"],
    ["took", " ", "took:"],
    ["site", "a.example/b", "site: https://a.example/b"],
    ["words", " a b ", "words: a b"],
  ])("reads what is typed for %s: %j", (key, typed, after) => {
    expect(setProperty(card, flash(`${key}:`), key, typed)).toEqual({ ok: true, text: flash(after) });
  });

  it("writes tags the way Obsidian reads them", () => {
    expect(setProperty(card, flash("tags: [a]"), "tags", ["a", "#two words"])).toEqual({
      ok: true,
      text: flash("tags: [a, two-words]"),
    });
  });

  it("keeps comments and numbers between the items of a list", () => {
    expect(setProperty(card, flash("many:\n  - 2024\n  # b\n  - c"), "many", ["2024", "d"])).toEqual({
      ok: true,
      text: flash("many:\n  - 2024\n  # b\n  - d"),
    });
  });

  it("gives a title its quotes", () => {
    expect(setTitle(flash("score: 3"), "Kimchi: two ways")).toEqual({
      ok: true,
      text: flash('score: 3\ntitle: "Kimchi: two ways"'),
    });
  });

  it("keeps Windows line endings", () => {
    const text = flash("score: 3").replaceAll("\n", "\r\n");
    expect(setProperty(card, text, "many", ["a", "b"])).toEqual({
      ok: true,
      text: flash("score: 3\nmany:\n  - a\n  - b").replaceAll("\n", "\r\n"),
    });
    expect(setProperty(card, text, "known", 2)).toEqual({
      ok: true,
      text: flash("score: 3\nknown: 2").replaceAll("\n", "\r\n"),
    });
  });

  it.each([
    ["words over two lines", "words: a", "words", "b\nc"],
    ["a list in a list", "many: [a, [b]]", "many", ["a"]],
    ["a picture that is no link", "photo: a.jpg", "photo", "b.jpg"],
    ["what is not a number", "size: 3", "size", Number.NaN],
    ["what is not an address", "site: https://a.example", "site", "a cake"],
    ["words for a number", "size: 3", "size", "three"],
    ["words for minutes", "took: 3", "took", "a while"],
    ["words where a number belongs", "size: big", "size", 3],
    ["a choice that is not offered", "status: to do", "status", "done"],
    ["taking away what is required", "level: easy", "level", null],
    ["a day that does not exist", "met: 2026-01-05", "met", "2026-02-30"],
    ["what is not a date", "met: 2026-01-05", "met", "soon"],
    ["writing over words that can't be read", "score: loved it", "score", 4],
    ["writing over an option that is gone", "status: someday", "status", "to do"],
    ["an option that would read as something else", "status: to do", "status", "[[Bristol]]"],
    ["more than the highest", "known: 3", "known", 6],
    ["part of a star", "known: 3", "known", 2.5],
    ["a value over two lines", "known:\n  3", "known", 4],
    ["the property twice", "known: 3\nknown: 4", "known", 5],
    ["a quoted name", '"known": 3', "known", 4],
  ])("refuses %s", (_why, properties, key, value) => {
    expect(setProperty(card, flash(properties), key, value).ok).toBe(false);
  });
});

it("noteTypeOf only trusts the properties", () => {
  expect(noteTypeOf(PAD_THAI)).toBe("recipe");
  expect(noteTypeOf('---\nkibako: "recipe" # yes\n---\n')).toBe("recipe");
  expect(noteTypeOf("# Note\n\nkibako: recipe\n")).toBeNull();
  expect(noteTypeOf("---\ntitle: x\n---\nkibako: recipe")).toBeNull();
});

describe("newNoteText", () => {
  it.each([
    { type: recipe, asks: [/## Ingredients/, /## Method/] },
    { type: person, asks: [] },
  ])("$type.id: has every section, and asks only for what the type requires", ({ type, asks }) => {
    const text = newNoteText(type);
    expect(noteTypeOf(text)).toBe(type.id);
    for (const section of type.sections) expect(text).toContain(`## ${section.heading}\n`);
    expect(said(text, type)).toEqual(asks.map((a) => expect.stringMatching(a)));
  });
});

describe("setNoteType", () => {
  it.each([
    ["no properties", "# Soup\n\nBoil it.\n", "---\nkibako: recipe\n---\n# Soup\n\nBoil it.\n"],
    ["an empty note", "", "---\nkibako: recipe\n---\n"],
    ["Windows line endings", "Boil\r\nit.", "---\r\nkibako: recipe\r\n---\r\nBoil\r\nit."],
    ["other properties", "---\ntags: [a] # mine\n---\nx", "---\nkibako: recipe\ntags: [a] # mine\n---\nx"],
    ["their Windows line endings", "---\r\na: 1\r\n---\r\n", "---\r\nkibako: recipe\r\na: 1\r\n---\r\n"],
    ["empty properties", "---\n---\nx", "---\nkibako: recipe\n---\nx"],
    ["a type that does not exist", "---\na: 1\nkibako: tea\n---\n", "---\na: 1\nkibako: recipe\n---\n"],
    ["a type left blank", "---\nkibako:\n---\n", "---\nkibako: recipe\n---\n"],
    ["a rule at the top", "---\nBoil it.", "---\nkibako: recipe\n---\n---\nBoil it."],
    ["a byte order mark", "\uFEFFBoil it.", "\uFEFF---\nkibako: recipe\n---\nBoil it."],
  ])("names the type and leaves the rest alone: %s", (_what, before, after) => {
    expect(setNoteType(before, "recipe")).toEqual({ ok: true, text: after });
    expect(noteTypeOf(after)).toBe("recipe");
  });

  it.each([
    ["broken properties", "---\na: [1\n---\n"],
    ["words between two rules", "---\nJust words.\n---\n"],
    ["properties on one line", "---\n{ a: 1 }\n---\n"],
    ["a type over several lines", "---\nkibako:\n  - tea\n---\n"],
  ])("refuses what it would spoil: %s", (_what, text) => {
    expect(setNoteType(text, "recipe").ok).toBe(false);
  });
});

it.each([
  [
    "---\ntags: [a]\n---\n\n# Title\n\nBuy **oat** milk at [[Shop|the shop]].\nMore.",
    "Buy oat milk at the shop.",
  ],
  ["- [ ] \n- [x] Call the bank", "Call the bank"],
  ["> [!note] Bring keys", "Bring keys"],
  ["![[map.png]]\n---\n1. Turn left", "Turn left"],
  ["```js\ncode()\n```\n%% private %%\n<!-- x\ny -->\nWords", "Words"],
  ["Use ==the good== pan if a == b", "Use the good pan if a == b"],
  ["#idea for later", "#idea for later"],
  ["# Only a title\n", ""],
])("firstLine skips what is not prose: %j", (text, line) => {
  expect(firstLine(text)).toBe(line);
});

it.each([
  [
    "**Pros:** calm, *very* pretty\n\n**Cons:** ~~short~~ _slow_",
    "Pros: calm, very pretty\nCons: short slow",
  ],
  [
    "### Why\n- [[Priya Raman|Priya]] said so\n1. `Read` [this](https://a.example)",
    "Priya said so\nRead this",
  ],
  ["%%not for a card%%\n```js\nlet a_b = 1\n```\n![[cover.jpg]]\nsnake_case_name", "snake_case_name"],
  ["![[cover.jpg]]", ""],
  ["★★★★☆\n---\n🔥", "★★★★☆\n🔥"],
  [
    "имя_файла_тест 変数_名前_一覧 https://a.example/_b_/~~c~~",
    "имя_файла_тест 変数_名前_一覧 https://a.example/_b_/~~c~~",
  ],
  ["`_a_` and _b_", "_a_ and b"],
  ["one\n".repeat(300), "one\n".repeat(100).trim()],
])("firstWords is what a card shows of prose: %j", (prose, words) => {
  expect(firstWords(prose)).toBe(words);
});

it.each([
  ["- [[Priya Raman]]: it's for her", "It's for her"],
  ["- [ ] **[[Priya Raman]]** - bring the *blue* mug", "Bring the blue mug"],
  ["- [[Priya Raman]]", ""],
  ["## [[Priya Raman]]", ""],
  ["> Dinner with [[Priya Raman]] and Tom. %%a surprise%%", "Dinner with Priya Raman and Tom."],
  ["[[Priya Raman]] and Tom came round", "Priya Raman and Tom came round"],
  ["| [[Priya Raman]] | vegetarian |", "Priya Raman, vegetarian"],
  [
    `${"A long day at the studio, glazing. ".repeat(6)}Then tea with [[Priya Raman]].`,
    "Then tea with Priya Raman.",
  ],
  [`${"word ".repeat(60)}[[Priya Raman]]`, `…${"word ".repeat(17)}Priya Raman`],
  ["The line moved since", ""],
])("wordsAround says what a line says about its link: %j", (line, words) => {
  expect(wordsAround(line, "[[Priya Raman]]")).toBe(words);
});

it("wordsAround ends a long paragraph at a word, and says there was more", () => {
  const words = wordsAround(`Tea with [[Priya Raman]]. ${"Then we walked. ".repeat(40)}`, "[[Priya Raman]]");
  expect(words.length).toBeLessThanOrEqual(300);
  expect(words).toMatch(/^Tea with Priya Raman\. .+ (?:Then|we|walked\.)…$/);
  // Without spaces to end at, it is cut where it is full.
  expect(wordsAround(`和 [[Priya Raman]]${"走".repeat(400)}`, "[[Priya Raman]]")).toHaveLength(300);
});

describe("archiving", () => {
  const text = "---\nkibako: person # hers\n# my own words\n---\n## Notes\nTall.\n";
  const person = typeOf("person");
  const read = (t: string) => parseNote(person, t, { fileName: "Ada" });

  it("is a property of every type, on one line of its own", () => {
    const away = setArchived(text, true);
    expect(away).toEqual({ ok: true, text: text.replace("words\n", "words\narchived: true\n") });
    if (!away.ok) return;
    expect(read(away.text)).toMatchObject({ data: { archived: true }, problems: [] });
    expect(setArchived(away.text, false)).toEqual({ ok: true, text: away.text.replace("true", "false") });
  });

  it("works for a note without a type, also one without properties", () => {
    expect(setArchived("Words.\n", true)).toEqual({ ok: true, text: "---\narchived: true\n---\nWords.\n" });
    const tagged = "---\ntags: [a]\n---\nWords.\n";
    expect(setArchived(tagged, true)).toEqual({
      ok: true,
      text: tagged.replace("]\n", "]\narchived: true\n"),
    });
  });

  it("says when it is written another way, and the note is not put away", () => {
    const { data, problems } = read(text.replace("---\n##", "archived: yes\n---\n##"));
    expect(data.archived).toBeUndefined();
    expect(problems).toMatchObject([{ line: 4, message: "archived: write true or false" }]);
  });

  it("leaves a property of that name that means something else alone", () => {
    const dated = text.replace("---\n##", "archived: 2024-03-01\n---\n##");
    expect(read(dated).problems).toEqual([]);
    expect(setArchived(dated, true)).toMatchObject({ ok: false });
  });
});
