import { expect, it } from "vitest";
import { byCategory, categoryOf, placeOf } from "../src/categories.ts";

it("gathers collections under their category, whatever its capitals, and leaves the others alone", () => {
  const of = (id: string, category: string | null) => ({ type: { id, folder: id, category } });
  const [pattern, person, problem, recipe] = [
    of("pattern", "Study"),
    of("person", null),
    of("problem", "study"),
    of("recipe", "Kitchen"),
  ];
  expect(byCategory([pattern, person, problem, recipe], [])).toEqual({
    alone: [person],
    categories: [
      { name: "Kitchen", collections: [recipe], notes: [] },
      { name: "Study", collections: [pattern, problem], notes: [] },
    ],
    others: [],
  });
});

it("a folder leads to the type in it, or to the category of the types below it", () => {
  const of = (folder: string, category: string | null) => ({ folder, category });
  const [problem, pattern, recipe] = [
    of("study/problems", "Study"),
    of("Study/patterns/", "study"),
    of("home/cooking", null),
  ];
  const types = [problem, pattern, recipe];
  expect(placeOf("study/problems", types)).toEqual({ type: problem });
  expect(placeOf("study/patterns", types)).toEqual({ type: pattern });
  expect(placeOf("study", types)).toEqual({ category: "Study" });
  expect(placeOf("home", types)).toBeNull();
  expect(placeOf("stud", types)).toBeNull();
  expect(placeOf("study", [...types, of("study/books", "Reading")])).toBeNull();
});

it("a note without a type is in the category of the folder it is kept in, however deep, or in none", () => {
  const of = (folder: string, category: string | null) => ({ type: { folder, category } });
  const collections = [of("study/problems", "Study"), of("study/patterns", "study"), of("cooking", null)];
  const at = (path: string) => ({ path });
  const [tips, draft, beside, knives, study, old] = [
    at("study/Tips.md"),
    at("Study/drafts/old/Plan.md"),
    at("study/patterns/Loose.md"),
    at("cooking/Knives.md"),
    at("Study.md"),
    at("archive/study/Tips.md"),
  ];
  const { categories, others } = byCategory(collections, [tips, draft, beside, knives, study, old]);
  expect(categories.map((c) => c.notes)).toEqual([[tips, draft, beside]]);
  expect(others).toEqual([knives, study, old]);
  // Two categories in one folder: a note right in it belongs to neither.
  const types = [...collections.map((c) => c.type), { folder: "study/books", category: "Reading" }];
  expect(categoryOf("study/Tips.md", types)).toBeNull();
  expect(categoryOf("study/books/Tips.md", types)).toBe("Reading");
});

it("a type deep in a folder does not claim everything in it", () => {
  const types = [
    { folder: "areas/cs/problems", category: "Study" },
    { folder: "/", category: "Diary" },
  ];
  expect(categoryOf("areas/cs/Tips.md", types)).toBe("Study");
  expect(categoryOf("areas/garden/Plan.md", types)).toBeNull();
  expect(categoryOf("Loose.md", types)).toBeNull();
});
