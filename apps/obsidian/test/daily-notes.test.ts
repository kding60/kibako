import type { Part } from "@core/vault";
import { describe, expect, it, vi } from "vitest";
import {
  byMonth,
  commonHeadings,
  dayName,
  entriesOf,
  filledIn,
  inFolder,
  monthFrom,
} from "../src/daily-notes.ts";

it("a day's name is what the format reads: the path below the folder", () => {
  expect(dayName("daily/2026-12-22.md", "daily")).toBe("2026-12-22");
  expect(dayName("Daily/2026/12/22.md", "/daily/")).toBe("2026/12/22");
  expect(dayName("2026-12-22.md", "")).toBe("2026-12-22");
  expect(dayName("daily log/2026-12-22.md", "daily")).toBeNull();
  expect(dayName("daily/plan.canvas", "daily")).toBeNull();
  expect([inFolder("daily/2026/", "daily"), inFolder("dailies/", "daily")]).toEqual([true, false]);
});

it("the menu has the headings that come back, in the newest day's order", () => {
  const days = [["Done", "Lunch with Tom"], ["Plans", "done", "Done"], ["Plans"]];
  expect(commonHeadings(days)).toEqual(["Done", "Plans"]);
  const many = Array.from({ length: 14 }, (_, i) => `H${i}`);
  expect(commonHeadings([many, many, many.slice(4)])).toEqual(many.slice(4));
});

describe("entriesOf", () => {
  const days = Array.from({ length: 50 }, (_, i) => i);
  const part = (heading: string | null, text: string): Part => ({ heading, text });

  it("reads only the days it needs, and says whether there are earlier ones", async () => {
    const read = vi.fn(async () => [part(null, "words")]);
    const { entries, more } = await entriesOf(days, null, 10, read);
    expect(entries.map((e) => e.day)).toEqual(days.slice(0, 10));
    expect(more).toBe(true);
    expect(read).toHaveBeenCalledTimes(11);
    expect((await entriesOf(days, null, 50, read)).more).toBe(false);
  });

  it("with a heading goes on until there are enough days that say something under it", async () => {
    const read = async (day: number) =>
      day % 10 === 0 ? [part("Done", "x"), part("LEARNED:", `${day}`)] : [part("Done", "x")];
    const { entries, more } = await entriesOf(days, "Learned", 3, read);
    expect(entries.map((e) => [e.day, e.parts.map((p) => p.text)])).toEqual([
      [0, ["0"]],
      [10, ["10"]],
      [20, ["20"]],
    ]);
    expect(more).toBe(true);
    expect((await entriesOf(days, "Learned", 5, read)).more).toBe(false);
  });

  it("shows more of a part that is read by itself", async () => {
    const read = async () => [part("Done", "word ".repeat(200).trim())];
    expect((await entriesOf([1], null, 9, read)).entries[0]?.parts[0]?.cut).toBe(true);
    expect((await entriesOf([1], "Done", 9, read)).entries[0]?.parts[0]?.cut).toBe(false);
  });
});

it("days stand under their month", () => {
  const entries = ["2026-12-02", "2026-12-01", "2026-11-30", "2025-11-30"].map((date) => ({ day: { date } }));
  expect(byMonth(entries).map((m) => [m.month, m.entries.length])).toEqual([
    ["2026-12", 2],
    ["2026-11", 1],
    ["2025-11", 1],
  ]);
});

it("a template is filled in for the day it is about", () => {
  const format = (as: string) => `<${as}>`;
  expect(filledIn("# {{title}}\n{{date}} {{Date:dddd}} {{time}} {{other}}", "$& 22", format)).toBe(
    "# $& 22\n<YYYY-MM-DD> <dddd> <HH:mm> {{other}}",
  );
});

it("months go on over the year's end", () => {
  expect([monthFrom("2026-12", 1), monthFrom("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
});
