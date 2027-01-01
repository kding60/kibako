import { expect, it } from "vitest";
import {
  byCategory,
  byNearness,
  destinations,
  folderOfCategory,
  folderOfType,
  isKeptIn,
  placeOf,
  placeOfNote,
} from "../src/categories.ts";

it("gathers collections under their category, whatever its capitals, and leaves the others alone", () => {
  const of = (id: string, category: string | null) => ({ type: { id, folder: id, category } });
  const [pattern, person, problem, recipe] = [
    of("pattern", "Study"),
    of("person", null),
    of("problem", "study"),
    of("recipe", "Kitchen"),
  ];
  expect(byCategory([pattern, person, problem, recipe], [])).toEqual({
    alone: [{ ...person, notes: [] }],
    categories: [
      { name: "Kitchen", collections: [{ ...recipe, notes: [] }], notes: [] },
      {
        name: "Study",
        collections: [
          { ...pattern, notes: [] },
          { ...problem, notes: [] },
        ],
        notes: [],
      },
    ],
    inbox: [],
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
  // Two categories in one folder: it leads to neither, unless it has the name of one.
  const mixed = [of("school/problems", "Study"), of("school/books", "Reading")];
  expect(placeOf("school", mixed)).toBeNull();
  expect(placeOf("study", [...types, of("study/books", "Reading")])).toEqual({ category: "Study" });
});

it("a note without a type is with the collection or the category whose folder it is in, however deep, or with none", () => {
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
  const deep = at("Cooking/how to/Stock.md");
  const listed = byCategory(collections, [tips, draft, beside, knives, deep, study, old]);
  expect(listed.categories.map((c) => c.notes)).toEqual([[tips, draft]]);
  expect(listed.categories[0]?.collections.map((c) => c.notes)).toEqual([[], [beside]]);
  expect(listed.alone.map((c) => c.notes)).toEqual([[knives, deep]]);
  expect(listed.others).toEqual([study, old]);
  // A type's folder inside another type's, and types at more than one depth: still one list for each note.
  const books = ["study/books", "study/books/chapters", "study/cs/problems", "study/cs/patterns"];
  const [cs, chapter] = [at("study/cs/Tips.md"), at("study/books/chapters/Loose.md")];
  const [inside] = byCategory(
    books.map((folder) => of(folder, "Study")),
    [cs, chapter],
  ).categories;
  expect(inside?.notes).toEqual([cs]);
  expect(inside?.collections.map((c) => c.notes)).toEqual([[], [chapter], [], []]);
  // Two categories in one folder: a note right in it belongs to neither.
  const types = [
    { folder: "school/problems", category: "Study" },
    { folder: "school/books", category: "Reading" },
  ];
  expect(placeOfNote("school/Tips.md", types)).toBeNull();
  expect(placeOfNote("school/books/Tips.md", types)).toEqual({ type: types.at(-1) });
  // A type kept in another's folder has the notes in its own.
  const nested = [{ folder: "school", category: null }, ...types];
  expect(placeOfNote("school/Tips.md", nested)).toEqual({ type: nested[0] });
  expect(placeOfNote("school/books/Tips.md", nested)).toEqual({ type: types.at(-1) });
});

it("a type deep in a folder does not claim everything in it", () => {
  const types = [
    { folder: "areas/cs/problems", category: "Study" },
    { folder: "/", category: "Diary" },
  ];
  expect(placeOfNote("areas/cs/Tips.md", types)).toEqual({ category: "Study" });
  expect(placeOfNote("areas/garden/Plan.md", types)).toBeNull();
  expect(placeOfNote("Loose.md", types)).toBeNull();
});

it("a note goes with a type in the type's folder, unless another type is listed first there", () => {
  const article = { folder: "Reading/", category: null };
  const book = { folder: "reading", category: null };
  expect(folderOfType(article, [article])).toBe("Reading");
  expect(folderOfType(book, [article, book])).toBeNull();
});

it("a note goes with a category in the folder that holds its types, or else in one with its name", () => {
  const of = (folder: string, category: string | null) => ({ folder, category });
  const study = [of("Areas/Study/problems", "Study"), of("Areas/Study/topics", "study")];
  expect(folderOfCategory("study", study)).toBe("Areas/Study");
  // Life's are at the top of the vault, and A's share a folder with B's.
  const types = [...study, of("ideas", "Life"), of("people", "Life"), of("mixed/a", "A"), of("mixed/b", "B")];
  expect(folderOfCategory("Life", types)).toBe("life");
  expect(folderOfCategory("Life", [...types, of("home/plants", "Life")])).toBe("life");
  expect(folderOfCategory("A", types)).toBe("a");
  expect(folderOfCategory("Study", [...types, of("Areas/Study/films", "Fun")])).toBe("study");
  // A type is kept in the folder with its name, and a folder can't have this one.
  expect(folderOfCategory("Life", [...types, of("Life", "Fun")])).toBeNull();
  expect(folderOfCategory("Food/Drink", [of("recipes", "Food/Drink")])).toBeNull();
});

it("a folder at the top of the vault goes with the category it is named after", () => {
  const types = [
    { folder: "ideas", category: "Life" },
    { folder: "work/life/plants", category: null },
  ];
  expect(placeOf("life", types)).toEqual({ category: "Life" });
  expect(placeOfNote("Life/notes/Plan.md", types)).toEqual({ category: "Life" });
  expect(placeOfNote("archive/life/Plan.md", types)).toBeNull();
  expect(placeOfNote("work/life/Plan.md", types)).toBeNull();
  // Its name says less than the types that are in it.
  expect(placeOf("life", [...types, { folder: "life/films", category: "Fun" }])).toEqual({ category: "Fun" });
});

it("a note is moved only where that changes its list", () => {
  const types = [
    { folder: "study/problems", category: "Study" },
    { folder: "ideas", category: null },
  ];
  expect(isKeptIn("Ideas/old/Plan.md", "ideas", types)).toBe(true);
  expect(isKeptIn("study/interviews/Plan.md", "study", types)).toBe(true);
  expect(isKeptIn("archive/old/Plan.md", "archive", types)).toBe(true);
  // Two folders hold types of Life: a note in either is with Life already.
  const life = [
    { folder: "life/recipes", category: "Life" },
    { folder: "home/plants", category: "Life" },
  ];
  expect(isKeptIn("home/Plan.md", "life", life)).toBe(true);
  // From the collection to its category, and from anywhere else.
  expect(isKeptIn("study/problems/Plan.md", "study", types)).toBe(false);
  expect(isKeptIn("archive/ideas/Plan.md", "ideas", types)).toBe(false);
  expect(isKeptIn("ideas.md", "ideas", types)).toBe(false);
});

it("the inbox at the top of the vault is apart from the others, unless a type or a category has the folder", () => {
  const of = (folder: string, category: string | null) => ({ type: { folder, category } });
  const at = (path: string) => ({ path });
  const [idea, deep, loose, older] = [
    at("Inbox/Idea.md"),
    at("inbox/trips/Plan.md"),
    at("inbox.md"),
    at("old/inbox/Idea.md"),
  ];
  const notes = [idea, deep, loose, older];
  expect(byCategory([of("ideas", null)], notes)).toMatchObject({
    inbox: [idea, deep],
    others: [loose, older],
  });
  expect(byCategory([of("inbox/trips", null)], notes)).toMatchObject({
    alone: [{ notes: [deep] }],
    inbox: [idea],
  });
  expect(byCategory([of("inbox", null)], notes)).toMatchObject({
    alone: [{ notes: [idea, deep] }],
    inbox: [],
  });
  expect(byCategory([of("mail", "Inbox")], notes)).toMatchObject({
    categories: [{ notes: [idea, deep] }],
    inbox: [],
  });
});

it("a note can go to every collection and category that has a folder for it, except where it is", () => {
  const of = (name: string, folder: string, category: string | null) => ({
    type: { name, folder, category },
  });
  const recipes = of("Recipes", "cooking", null);
  const [problems, topics] = [
    of("Problems", "study/problems", "Study"),
    of("Topics", "study/topics", "Study"),
  ];
  // Listed with Problems, whose folder it is: there is no way to keep a note with this one.
  const same = of("Puzzles", "study/problems", "Study");
  const types = [problems, same, recipes, topics].map((c) => c.type);
  const listed = { alone: [recipes], categories: [{ name: "Study", collections: [topics, problems, same] }] };
  const to = (path: string) => destinations(listed, types, path).map((d) => [d.name, d.folder, d.category]);
  expect(to("inbox/Plan.md")).toEqual([
    ["Recipes", "cooking", null],
    ["Study", "study", null],
    ["Topics", "study/topics", "Study"],
    ["Problems", "study/problems", "Study"],
  ]);
  expect(to("study/topics/Plan.md").map(([name]) => name)).toEqual(["Recipes", "Study", "Problems"]);
});

it("sets the type the person is at apart, or those of its category", () => {
  const types = [
    { id: "article", category: null },
    { id: "problem", category: "study" },
    { id: "recipe", category: null },
    { id: "topic", category: "Study" },
  ];
  const at = (current: string | null) => byNearness(types, current).near.map((t) => t.id);
  expect(at("type:recipe")).toEqual(["recipe"]);
  expect(byNearness(types, "type:recipe").rest.map((t) => t.id)).toEqual(["article", "problem", "topic"]);
  expect(at("category:Study")).toEqual(["problem", "topic"]);
  expect(at("notes:Study")).toEqual(at("category:Study"));
  for (const elsewhere of [null, "home", "folder:garden", "note:Things.md"])
    expect(at(elsewhere)).toEqual([]);
});
