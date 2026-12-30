import { isLeftOut } from "@core/vault";
import { expect, it } from "vitest";
import { byFolder, foldersMoved, topLevel } from "../src/other-notes.ts";

it.each([
  ["_types/recipe.md", true],
  ["_site.md", true],
  ["Daily/2026-12-23.md", true],
  ["daily notes/a.md", false],
  ["work/old/a.md", true],
  ["work/a.md", false],
  ["loose.md", false],
  ["scratchpad.md", true],
  ["work/Scratchpad.md", false],
])("leaves out Kibako's files and the chosen folders: %s", (path, out) => {
  expect(isLeftOut(path, ["daily/", " /work/old", "", "/"])).toBe(out);
});

it("groups by folder, loose notes first and the latest change on top", () => {
  const note = (path: string, mtime: number) => ({ path, stat: { mtime } });
  const files = [note("b/one.md", 1), note("a/x/two.md", 2), note("loose.md", 3), note("b/three.md", 4)];
  expect(byFolder(files).map((f) => [f.path, f.files.map((n) => n.path)])).toEqual([
    ["", ["loose.md"]],
    ["a/x", ["a/x/two.md"]],
    ["b", ["b/three.md", "b/one.md"]],
  ]);
});

it("lists the vault's own folders, counting what is deeper inside, and loose notes apart", () => {
  const files = ["b/x/one.md", "Zed.md", "a/two.md", "b/three.md", "Loose.md"].map((path) => ({ path }));
  expect(topLevel(files)).toEqual({
    folders: [
      { name: "a", count: 1 },
      { name: "b", count: 2 },
    ],
    loose: [{ path: "Loose.md" }, { path: "Zed.md" }],
  });
});

it("a hidden folder stays hidden under its new name", () => {
  const hidden = ["/Private/", "work/old", "privates"];
  expect(foldersMoved(hidden, "private", "life/Mine")).toEqual(["life/Mine", "work/old", "privates"]);
  expect(foldersMoved(hidden, "work", "jobs")).toEqual(["/Private/", "jobs/old", "privates"]);
  expect(foldersMoved(hidden, "work/older", "x")).toBe(hidden);
});
