import { describe, expect, it } from "vitest";
import { endsInProse, isName, matching, nameAt } from "../src/at-names.ts";

describe("a name typed after an @", () => {
  it("is what stands between it and the cursor", () => {
    expect(nameAt("Lunch with @Pri")).toEqual({ at: 11, query: "Pri" });
    expect(nameAt("@")).toEqual({ at: 0, query: "" });
    expect(nameAt("- (@Priya Ra")).toEqual({ at: 3, query: "Priya Ra" });
    expect(nameAt("和@小明")).toEqual({ at: 1, query: "小明" });
  });

  it("is not an address, a link, code or an @ by itself", () => {
    for (const text of ["me@home", "[[@pri", "[@smith", "`npm i @scope", "at @ noon", "a @b [[c]]", "none"])
      expect(nameAt(text)).toBeNull();
    expect(nameAt("`code` and @pri")?.query).toBe("pri");
  });

  it("counts only in prose", () => {
    expect(endsInProse("---\nmet: @pri")).toBe(false);
    expect(endsInProse("---\nmet: x\n---\n@pri")).toBe(true);
    expect(endsInProse("```js\n@pri")).toBe(false);
    expect(endsInProse("```js\nx\n```\n@pri")).toBe(true);
  });

  it("is a new one when it is written as a name", () => {
    for (const name of ["Priya", "Priya Shah", "Anne-Marie O’Neill", "小明"]) expect(isName(name)).toBe(true);
    for (const text of ["", "P", "priya", "Priya ", "Priya went", "Home at 5", "A/B", "Ann: hi"])
      expect(isName(text)).toBe(false);
  });
});

describe("the notes it could be", () => {
  const note = (title: string, id: string, more = {}) => ({
    titles: [title],
    aliases: [] as string[],
    archived: false,
    first: false,
    type: { id },
    ...more,
  });
  const notes = [
    note("The Prices", "shelf"),
    note("Priya Shah", "person", { archived: true }),
    note("Priya Raman", "person", { aliases: ["Pip"] }),
    note("Elena García", "person"),
    note("Prior Park", "place"),
  ];
  const names = (query: string, most = 8, from = notes) => matching(from, query, most).map((m) => m.name);

  it("have a word that starts like it, of any type, the archived last", () => {
    expect(names("pri")).toEqual(["Prior Park", "Priya Raman", "The Prices", "Priya Shah"]);
    expect(names("pri", 2)).toHaveLength(2);
    expect(names("garcia")).toEqual(["Elena García"]);
    expect(names("riya")).toEqual([]);
    expect(names("")).toEqual([]);
    expect(names("7", 8, [note("7. Reverse Integer", "problem")])).toEqual([]);
  });

  it("have the ticked ones first of those that start like it, and no further", () => {
    const all = [
      note("Anders", "person"),
      note("Anya", "person", { first: true }),
      note("Joan Andrews", "person", { first: true }),
      note("Andy", "person", { first: true, archived: true }),
    ];
    expect(names("an", 8, all)).toEqual(["Anya", "Anders", "Joan Andrews", "Andy"]);
  });

  it("go by a nickname too", () => {
    expect(matching(notes, "pip", 8)).toMatchObject([{ name: "Pip", note: { titles: ["Priya Raman"] } }]);
  });

  it("are not all of the type that has the most", () => {
    const problems = Array.from({ length: 20 }, (_, i) => note(`Prime ${i}`, "problem"));
    expect(names("pri", 6, [...problems, ...notes])).toEqual([
      "Prime 0",
      "Prime 1",
      "Prime 2",
      "Prior Park",
      "Priya Raman",
      "The Prices",
    ]);
    expect(names("pri", 6, problems)).toHaveLength(6);
  });
});
