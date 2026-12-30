// What a folder that is added with an @ comes to.
import { parseTypeFile, type VaultType } from "@core/vault";
import { describe, expect, it, vi } from "vitest";
import { addable } from "../src/ask/addable.ts";

const type = parseTypeFile("dish", "```yaml\nname: Dishes\nfolder: food\nfields:\n  city: text\n```")
  .type as VaultType;

function setUp(notes: Record<string, { typed?: boolean; archived?: boolean; size?: number }>) {
  const files = Object.entries(notes).map(([path, more], at) => ({
    path,
    basename: path.replace(/^.*\/|\.md$/g, ""),
    parent: { path: path.includes("/") ? path.replace(/\/[^/]*$/, "") : "/" },
    stat: { mtime: at, size: more.size ?? 10 },
    ...more,
  }));
  const of = (path: string) => files.find((f) => f.path === path);
  const read = vi.fn(async (file: { path: string }) => `text of ${file.path}`);
  const store = {
    linkable: () =>
      files
        .filter((f) => f.typed)
        .map((file) => ({
          file,
          type,
          titles: [file.basename],
          aliases: [],
          archived: file.archived === true,
        })),
    ordinaryNotes: () => files.filter((f) => !f.typed && f.path !== "Scratchpad.md"),
    scratchpad: () => of("Scratchpad.md") ?? null,
    isArchived: (file: { archived?: boolean }) => file.archived === true,
    typeAt: (path: string) => (of(path)?.typed ? type : null),
    readAll: async (all: { path: string }[]) =>
      all.map(({ path }) => ({ type, record: { id: path, type: "dish", data: { city: "Lyon" } } })),
  };
  const app = { vault: { read, getFileByPath: (path: string) => of(path) ?? null } };
  const made = addable(...([app, store, async () => {}] as unknown as Parameters<typeof addable>));
  const words = (name: string) => {
    const place = made.places().find((p) => p.name === name);
    if (!place) throw new Error(`no ${name}`);
    return made.placeInWords(place);
  };
  return { ...made, words, read };
}

it("offers the scratchpad, which the assistant can't find by itself", async () => {
  const { places, words } = setUp({ "Loose.md": {}, "Scratchpad.md": {} });
  expect(places().map((p) => p.name)).toEqual(["Loose", "Scratchpad"]);
  expect((await words("Scratchpad")).words).toContain("text of Scratchpad.md");
});

describe("a folder", () => {
  it("is offered with how many notes are in it and below it, and never Kibako's own", () => {
    const { places } = setUp({
      "food/Pie.md": { typed: true },
      "food/plans/week.md": {},
      "food/Old.md": { typed: true, archived: true },
      "_templates/x.md": {},
      "Loose.md": {},
    });
    expect(places().map((p) => `${p.name}: ${p.about}`)).toEqual([
      "food/: 2 notes",
      "plans/: 1 note",
      "Pie: Dishes",
      "Old: Dishes, archived",
      "week: food/plans",
      "Loose: Note",
    ]);
  });

  it("goes along whole when it is small, without what is archived or only begins like it", async () => {
    const { words } = setUp({
      "food/Pie.md": { typed: true },
      "food/plans/week.md": {},
      "food/Old.md": { typed: true, archived: true },
      "foodie/Other.md": {},
    });
    const { words: said, about } = await words("food/");
    expect(about).toBe("food/ (2 notes)");
    expect(said).toContain("text of food/Pie.md");
    expect(said).toContain("text of food/plans/week.md");
    expect(said).not.toMatch(/Old|Other/);
  });

  it("when it is large: typed notes by their values, the newest of the others whole, the rest by name", async () => {
    const { words, read } = setUp({
      "food/Pie.md": { typed: true, size: 30_000 },
      "food/a.md": { size: 30_000 },
      "food/b.md": { size: 30_000 },
    });
    const { words: said, about } = await words("food/");
    expect(about).toBe("food/ (3 notes, in part)");
    expect(said).toContain("Pie.md | Lyon");
    expect(said).toContain("text of food/b.md");
    expect(said).toMatch(/only by name:\nfood\/a\.md/);
    // Nothing is read that doesn't go along.
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("that is gone is an error", async () => {
    const { placeInWords, places } = setUp({ "food/Pie.md": {} });
    const [folder] = places();
    if (!folder) throw new Error("no folder");
    await expect(placeInWords({ ...folder, path: "gone" })).rejects.toThrow("gone");
  });
});
