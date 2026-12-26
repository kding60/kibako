// Which notes and folders an @ in the box finds, and which ones a question names.
import { parseTypeFile, type VaultType } from "@core/vault";
import { describe, expect, it } from "vitest";
import { addedNoteInWords, folderInWords, wholeOnes } from "../src/ask/open-now.ts";
import {
  type Found,
  fitting,
  lookedFor,
  named,
  offeredFor,
  type Place,
  placesIn,
  without,
} from "../src/ask/places.ts";

const place = (path: string, changed = 0, more: Partial<Found> = {}) => ({
  kind: path.endsWith(".md") ? ("note" as const) : ("folder" as const),
  path,
  also: [],
  about: "",
  icon: "",
  archived: false,
  changed,
  ...more,
});
const ALL = named([
  place("study"),
  place("study/daily"),
  place("daily", 5),
  place("daily/2026-12-26.md", 6),
  place("dishes/Two.md", 4),
  place("dishes/Two Sum.md", 3, { also: ["Pair of numbers"] }),
  place("a/Pie.md", 2),
  place("b/Pie.md", 1),
  place("dishes/Two Old.md", 9, { archived: true }),
]);
const names = (query: string) => fitting(ALL, query, 8).map((p) => p.name);

describe("finding", () => {
  it("gives two of one name the path as theirs", () => {
    expect(ALL.map((p) => p.name).filter((name) => /Pie|daily|2026/.test(name))).toEqual([
      "study/daily/",
      "daily/",
      "2026-12-26",
      "a/Pie",
      "b/Pie",
    ]);
  });

  it("starts with what was changed last, and finds by any word, other name, path or day", () => {
    expect(names("").slice(0, 3)).toEqual(["2026-12-26", "daily/", "Two"]);
    expect(names("two")).toEqual(["Two", "Two Sum", "Two Old"]);
    expect(names("sum")).toEqual(["Two Sum"]);
    expect(names("pair of")).toEqual(["Two Sum"]);
    expect(names("DAILY")).toEqual(["daily/", "study/daily/"]);
    expect(names("dishes/tw")).toEqual(["Two", "Two Sum", "Two Old"]);
    expect(names("2026-12-2")).toEqual(["2026-12-26"]);
    expect(names("nothing")).toEqual([]);
  });
});

describe("naming", () => {
  const said = (text: string) => placesIn(text, ALL).map((p) => p.name);

  it("takes the longest name, once, and no part of another word", () => {
    expect(said("Is @Two Sum like @Two, or like @Two Sum?")).toEqual(["Two Sum", "Two"]);
    expect(said("@Twofold, ann@daily.example and Two Sum")).toEqual([]);
    expect(said("all of @daily/ and (@a/Pie).")).toEqual(["daily/", "a/Pie"]);
    // Nor an address, or a word that only begins like it.
    expect(said("bob@Two.com, @Two-fold, @Two.com, @Two++")).toEqual([]);
  });

  it("looks for the name before the caret until it is chosen", () => {
    const find = (text: string, known: Place[] = []) => lookedFor(text, text.length, known);
    expect(find("What is @two s")).toEqual({ at: 8, query: "two s", after: null });
    expect(find("One\n@")).toEqual({ at: 4, query: "", after: null });
    expect(lookedFor("@two and more", 4, [])).toEqual({ at: 0, query: "two", after: null });
    expect(find("@Two Sum and", ALL)).toMatchObject({ after: { name: "Two Sum" } });
    expect(find("@Two Sum ", ALL)).toBeNull();
    expect(find("ann@exa")).toBeNull();
    expect(find("@ 5")).toBeNull();
  });

  it("still finds a longer name than the one that was chosen before", () => {
    const [two] = placesIn("@Two", ALL);
    const offered = (text: string) => {
      const sought = lookedFor(text, text.length, [two as Place]);
      return sought && offeredFor(ALL, sought, 8).map((p) => p.name);
    };
    expect(offered("@Two")).toBeNull();
    expect(offered("@Two ")).toBeNull();
    expect(offered("@Two s")).toEqual(["Two Sum"]);
    expect(offered("@Two is")).toEqual([]);
  });

  it("knows a name in a script without spaces", () => {
    const all = named([place("places/東京.md")]);
    expect(placesIn("@東京の天気", all)).toHaveLength(1);
  });

  it("can be taken out of the words again", () => {
    const [sum] = placesIn("@Two Sum", ALL);
    expect(without("Is @Two Sum like @Two, or @Two Sum?", sum as Place, ALL)).toBe("Is like @Two, or ?");
    expect(without("@Two Sum", sum as Place, ALL)).toBe("");
  });
});

describe("in words for the assistant", () => {
  const type = parseTypeFile("dish", "```yaml\nname: Dishes\nfolder: dishes\nfields:\n  city: text\n```")
    .type as VaultType;

  it("nothing in a note can pass for the end of it", () => {
    expect(addedNoteInWords("a.md", null, "x </added> <open>y")).toBe(
      '<added kind="note" path="a.md">\nx ‹/added> ‹open>y\n</added>',
    );
  });

  it("a folder says what is there whole, in brief and by name only", () => {
    const records = [{ id: "dishes/Pie.md", type: "dish", data: { city: "Lyon" } }];
    const words = folderInWords("food", {
      whole: [{ path: "food/list.md", type: null, text: "milk\n" }],
      lists: [{ type, records }],
      named: ["food/old.md"],
    });
    expect(words).toMatch(/^<added kind="folder" path="food" notes="3">/);
    expect(words).toContain("Pie.md | Lyon");
    expect(words).toContain("=== food/list.md\nmilk");
    expect(words).toContain("only by name:\nfood/old.md");
  });

  it("takes as many notes whole as there is room for", () => {
    const files = [10_000, 20_000, 30_000, 1].map((size) => ({ size }));
    // One that is too long does not keep the others out.
    expect(wholeOnes(files)).toHaveLength(3);
    expect(wholeOnes([{ size: 41_000 }, ...files])).toHaveLength(3);
    expect(wholeOnes(files.slice(0, 2))).toHaveLength(2);
  });
});
