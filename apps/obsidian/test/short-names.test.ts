import { expect, it } from "vitest";
import { addShortNames } from "../src/short-names.ts";

it("adds the ends of file names that no language goes by, and takes them back", () => {
  const modes = () => [
    { name: "Python", ext: ["py", "BUILD"] },
    { name: "C", ext: ["c", "h"], alias: ["ansi"] },
    { name: "Objective-C", ext: ["h", "m"] },
    { name: "Shell", alias: ["m"] },
  ];
  const now = modes();
  const undo = addShortNames(now);
  expect(now.map((mode) => mode.alias)).toEqual([["py", "BUILD"], ["ansi", "h"], undefined, ["m"]]);
  undo();
  expect(now).toEqual(modes());
});
