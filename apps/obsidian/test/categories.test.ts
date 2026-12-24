import { expect, it } from "vitest";
import { byCategory, placeOf } from "../src/categories.ts";

it("gathers collections under their category, whatever its capitals, and leaves the others alone", () => {
  const of = (id: string, category: string | null) => ({ type: { id, category } });
  const [pattern, person, problem, recipe] = [
    of("pattern", "Study"),
    of("person", null),
    of("problem", "study"),
    of("recipe", "Kitchen"),
  ];
  expect(byCategory([pattern, person, problem, recipe])).toEqual({
    alone: [person],
    categories: [
      { name: "Kitchen", collections: [recipe] },
      { name: "Study", collections: [pattern, problem] },
    ],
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
