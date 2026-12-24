import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { checkVault, findVault } from "../cli/check.ts";
import { starter } from "./helpers.ts";

let vault: string;
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(vault, path)), { recursive: true });
  writeFileSync(join(vault, path), text);
};
const recipe = (extra = "") =>
  `---\nkibako: recipe\n${extra}---\n## Ingredients\n- salt\n\n## Method\n1. Eat.\n`;

beforeEach(() => {
  vault = mkdtempSync(join(tmpdir(), "kibako-check-"));
  mkdirSync(join(vault, ".obsidian"));
  write("_types/recipe.md", starter("recipe"));
  write("daily/2026-12-23.md", "# An ordinary note\n");
  write("attachments/Pie.jpg", "");
});
afterEach(() => rmSync(vault, { recursive: true, force: true }));

it("passes a good vault and ignores ordinary notes", () => {
  write("cooking/Pie.md", recipe('photo: "[[pie.jpg]]"\n'));
  expect(checkVault(vault)).toEqual({ lines: ["OK: 1 note checked. Types: recipe"], errors: 0 });
});

it("names the file, the line and the fix", () => {
  write("cooking/Pie.md", recipe("rating: 9\nphoto: cake.jpg\n"));
  write("people/Al.md", "---\nkibako: person\n---\n");
  const { lines, errors } = checkVault(vault);
  expect(errors).toBe(3);
  expect(lines.join("\n")).toMatch(/cooking\/Pie\.md:3 {2}rating: /);
  expect(lines).toContain('cooking/Pie.md:4  photo: there is no image "cake.jpg" in the vault');
  expect(lines).toContain('people/Al.md:1  There is no type "person" (types: recipe)');
});

it("checks only the notes it is given, and says when one is not a Kibako note", () => {
  write("cooking/Bad.md", recipe("rating: 9\n"));
  write("cooking/Good.md", recipe());
  expect(checkVault(vault, ["cooking/Good.md"]).errors).toBe(0);
  expect(checkVault(vault, ["Good.md"], join(vault, "cooking")).errors).toBe(0);
  expect(checkVault(vault, ["daily/2026-12-23.md"]).lines[0]).toContain('add "kibako: <type>"');
  // On a disk that takes any case for the same file, the note is checked; elsewhere there is no such file.
  expect(checkVault(vault, ["cooking/bad.md"]).errors).toBe(1);
  expect(checkVault(vault, ["nope.md"]).lines[0]).toBe("nope.md:1  There is no such file in the vault");
  expect(checkVault(vault, ["../../etc/hosts"]).errors).toBe(1);
});

it("warns about two notes with one title without failing", () => {
  write("cooking/A.md", recipe("title: Pie\n"));
  write("cooking/B.md", recipe("title: pie\n"));
  const { lines, errors } = checkVault(vault, ["cooking/B.md"]);
  expect(errors).toBe(0);
  expect(lines[0]).toContain("warning: Has the same title as");
});

it("reports a broken type once, and points its notes at it", () => {
  write("_types/recipe.md", "no block");
  write("cooking/Pie.md", recipe());
  expect(checkVault(vault).lines.slice(0, 2)).toEqual([
    "_types/recipe.md:1  A type file needs a ```yaml block that lists its fields and sections",
    "cooking/Pie.md:1  Fix _types/recipe.md first",
  ]);
});

it("finds the vault from a folder inside it", () => {
  expect(findVault(join(vault, "daily"))).toBe(vault);
});

it("finds a photo by its name, by its folder and name, or beside the note, as the site and servers do", () => {
  write("attachments/pies/Apple.jpg", "");
  for (const photo of [
    "apple.jpg",
    "pies/apple.jpg",
    "attachments/pies/Apple.jpg",
    "https://a.example/x.jpg",
  ]) {
    write("cooking/Pie.md", recipe(`photo: "[[${photo}]]"\n`));
    expect([photo, checkVault(vault).errors]).toEqual([photo, 0]);
  }
  write("cooking/Pie.md", recipe('photo: "[[ies/apple.jpg]]"\n'));
  expect(checkVault(vault).errors).toBe(1);
});

it("says when a date is not a real day, and when a note is not UTF-8", () => {
  write("_types/person.md", starter("person"));
  write("people/Al.md", "---\nkibako: person\nbirthday: 2026-02-31\n---\n");
  write("people/Bo.md", "---\nkibako: person\nbirthday: --02-29\n---\n");
  expect(checkVault(vault).lines[0]).toMatch(/^people\/Al\.md:3 {2}birthday: Use a real date/);
  writeFileSync(join(vault, "people/Bo.md"), Buffer.from("---\nkibako: person\n---\nBj\xf8rn", "latin1"));
  expect(checkVault(vault, ["people/Bo.md"]).lines[0]).toContain("Is not saved as UTF-8");
});
