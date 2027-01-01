import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { versionOf } from "@core/vault";
import type { App } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadedNote, WaitingSuggestion } from "../src/store.ts";

vi.mock("obsidian", async () => ({
  TFile: class {},
  TFolder: class {},
  normalizePath: (path: string) => path.replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
  // The one that comes with Obsidian's own package.
  moment: createRequire(createRequire(import.meta.url).resolve("obsidian/package.json"))("moment"),
}));
const { TFile, TFolder } = await import("obsidian");
const { Store } = await import("../src/store.ts");

const TYPES = resolve(import.meta.dirname, "../../../packages/vault/types");
const PRIYA = "people/Priya.md";
const NOTE = `---
kibako: person
---
## Things I said I'd do
- [ ] Send the deck
- [ ] Introduce Dev
`;

/** Just enough of Obsidian's vault for the store. */
function vaultOf(texts: Map<string, string>) {
  let mtime = 1;
  const files = new Map<string, InstanceType<typeof TFile>>();
  const add = (path: string) => {
    const file = Object.assign(new TFile(), {
      path,
      name: path.replace(/^.*\//, ""),
      basename: path.replace(/^.*\//, "").replace(/\.md$/, ""),
      extension: "md",
      stat: { mtime: mtime++, ctime: 0, size: 0 },
    });
    files.set(path, file);
  };
  for (const path of texts.keys()) add(path);
  const read = async (file: { path: string }) => texts.get(file.path) ?? "";
  const vault = {
    getMarkdownFiles: () => [...files.values()],
    getRoot: () => ({
      children: [...new Set([...files.keys()].map((path) => path.split("/")[0] ?? ""))].map((name) =>
        Object.assign(files.has(name) ? new TFile() : new TFolder(), { name, path: name }),
      ),
    }),
    getAbstractFileByPath: (path: string) => files.get(path) ?? null,
    getFileByPath: (path: string) => files.get(path) ?? null,
    read,
    cachedRead: read,
    process: async (file: InstanceType<typeof TFile>, change: (text: string) => string) => {
      texts.set(file.path, change(texts.get(file.path) ?? ""));
      file.stat.mtime = mtime++;
    },
  };
  const trashFile = vi.fn(async (file: { path: string }) => {
    texts.delete(file.path);
    files.delete(file.path);
  });
  const renameFile = vi.fn(async (file: InstanceType<typeof TFile>, to: string) => {
    texts.set(to, texts.get(file.path) ?? "");
    texts.delete(file.path);
    files.delete(file.path);
    add(to);
  });
  // Obsidian's index, for `[[links]]` in the text and `key: "[[links]]"` in the properties.
  const find = (link: string) => [...files.values()].find((f) => f.basename === link) ?? null;
  const metadataCache = {
    getFirstLinkpathDest: find,
    getFileCache: ({ path }: { path: string }) => {
      const lines = (texts.get(path) ?? "").split("\n");
      const found = lines.flatMap((text, line) =>
        [...text.matchAll(/\[\[(.+?)\]\]/g)].map((m) => ({
          original: m[0],
          link: m[1] ?? "",
          position: { start: { line } },
          key: /^(\w+): "/.exec(text)?.[1],
        })),
      );
      return {
        frontmatter: {
          kibako: /^kibako: (.+)$/m.exec(lines.join("\n"))?.[1],
          archived: lines.includes("archived: true"),
          near: lines.includes("near: true"),
        },
        links: found.filter((l) => !l.key),
        frontmatterLinks: found.filter((l) => l.key),
      };
    },
    get resolvedLinks() {
      return Object.fromEntries(
        [...texts].map(([path, text]) => [
          path,
          Object.fromEntries(
            [...text.matchAll(/\[\[(.+?)\]\]/g)].flatMap((m) => {
              const to = find(m[1] ?? "");
              return to ? [[to.path, 1]] : [];
            }),
          ),
        ]),
      );
    },
  };
  return {
    app: { vault, fileManager: { trashFile, renameFile }, metadataCache } as unknown as App,
    vault,
    trashFile,
  };
}

let texts: Map<string, string>;
let made: ReturnType<typeof vaultOf>;
let store: InstanceType<typeof Store>;
const open = async () => {
  const file = made.vault.getAbstractFileByPath(PRIYA);
  return (await store.read(file as InstanceType<typeof TFile>)) as LoadedNote;
};

beforeEach(async () => {
  texts = new Map([
    ["_types/person.md", readFileSync(resolve(TYPES, "person.md"), "utf8")],
    [PRIYA, NOTE],
  ]);
  made = vaultOf(texts);
  store = new Store(made.app);
  await store.loadTypes();
});

describe("writing on a page", () => {
  it("saves a section and says what the note is now, before Obsidian does", async () => {
    const { record } = await open();
    const field = "data.things_i_said_i_d_do";
    const saved = await store.write(
      record,
      field,
      "- [ ] Send the deck\n- [ ] Introduce Dev",
      "- [ ] Rest\nSleep",
    );
    expect(saved).toMatchObject({ ok: true, field, words: "- [ ] Rest\n- [ ] Sleep" });
    expect("note" in saved && saved.note?.record.data.things_i_said_i_d_do).toHaveLength(2);
    expect(texts.get(PRIYA)).toBe(NOTE.replace(/- \[ \] Send.*\n.*\n/, "- [ ] Rest\n- [ ] Sleep\n"));
    expect(await store.write(record, field, "- [ ] Send the deck", "- [ ] x")).toMatchObject({
      ok: false,
      now: { field, words: "- [ ] Rest\n- [ ] Sleep" },
    });
  });

  it("renames the file, and keeps in a title what a file's name can't have", async () => {
    const { record } = await open();
    expect(await store.rename(record, "Priya Shah")).toEqual({ ok: true });
    expect(texts.get("people/Priya Shah.md")).toBe(NOTE);
    const next = { ...record, id: "people/Priya Shah.md" };
    expect(await store.rename(next, "Priya: a friend?")).toEqual({ ok: true });
    const path = "people/Priya a friend.md";
    expect(texts.get(path)).toBe(NOTE.replace("person\n", 'person\ntitle: "Priya: a friend?"\n'));
    await store.rename({ ...record, id: path }, "Priya");
    expect(texts.get(PRIYA)).toBe(NOTE.replace("person\n", "person\ntitle: Priya\n"));
  });

  it("leaves the name of a file that never was its title, and other notes", async () => {
    texts.set(PRIYA, NOTE.replace("person\n", "person\ntitle: Pip\n"));
    const { record } = await open();
    expect(await store.rename(record, "Pippa")).toEqual({ ok: true });
    expect(texts.get(PRIYA)).toContain("title: Pippa\n");
    texts.set("people/Dev.md", NOTE);
    made = vaultOf(texts);
    store = new Store(made.app);
    await store.loadTypes();
    texts.set(PRIYA, NOTE);
    expect(await store.rename(record, "Dev")).toMatchObject({ ok: false });
    expect(await store.rename(record, "???")).toMatchObject({ ok: false });
    expect(texts.get(PRIYA)).toBe(NOTE);
  });
});

describe("ticking a task", () => {
  const tick = (note: LoadedNote, index: number, done: boolean) => {
    const field = "things_i_said_i_d_do";
    const task = (note.record.data[field] as { what: string }[])[index];
    return store.patch(note.record, `data.${field}`, { ...task, done }, index);
  };

  it("two quick ticks from the same drawing are both saved, and can be taken back", async () => {
    const note = await open();
    expect(await Promise.all([tick(note, 0, true), tick(note, 1, true)])).toMatchObject([
      { ok: true },
      { ok: true },
    ]);
    expect(texts.get(PRIYA)).toContain("- [x] Send the deck\n- [x] Introduce Dev\n");
    await tick(note, 0, false);
    expect(texts.get(PRIYA)).toContain("- [ ] Send the deck\n- [x] Introduce Dev\n");
  });

  it("a save that fails is a message, not a crash", async () => {
    const note = await open();
    made.vault.process = async () => {
      throw new Error("EROFS");
    };
    expect(await tick(note, 0, true)).toEqual({ ok: false, message: "“Priya” could not be saved." });
  });

  it("a day alone moves the task, or adds one, without ticking it", async () => {
    const note = await open();
    const field = "data.things_i_said_i_d_do";
    await store.patch(note.record, field, { what: "Send the deck", due: "2027-01-04" }, 0);
    await store.patch(note.record, field, { what: "Ring her", due: "2027-01-05" });
    expect(texts.get(PRIYA)).toContain("- [ ] Send the deck (due 2027-01-04)\n");
    expect(texts.get(PRIYA)).toContain("\n- [ ] Ring her (due 2027-01-05)\n");
  });

  it("anything but a checkbox or a task is refused", async () => {
    const note = await open();
    expect(await store.patch(note.record, "data.name", "Someone else")).toMatchObject({ ok: false });
    expect(texts.get(PRIYA)).toBe(NOTE);
  });
});

it("knows which notes to offer first after an @", async () => {
  const type =
    "name: People\nfolder: people\nfields:\n  near: checkbox\ncollection: { style: index, first: near }";
  texts.set("_types/person.md", `# People\n\n\`\`\`yaml\n${type}\n\`\`\`\n`);
  texts.set("people/Mum.md", "---\nkibako: person\nnear: true\n---\n");
  made = vaultOf(texts);
  store = new Store(made.app);
  await store.loadTypes();
  expect(store.linkable().map((n) => [n.file.basename, n.first])).toEqual([
    ["Priya", false],
    ["Mum", true],
  ]);
});

it("an archived note leaves its collection and comes back", async () => {
  const [people] = store.collections();
  expect([people?.files.length, people?.archived.length]).toEqual([1, 0]);
  expect(await store.setArchived(PRIYA, true)).toMatchObject({ ok: true });
  expect(store.collections()[0]).toMatchObject({ files: [], archived: [{ path: PRIYA }] });
  await store.setArchived(PRIYA, false);
  expect(store.collections()[0]?.files).toHaveLength(1);
});

describe("a suggested deletion", () => {
  const file = "_suggestions/1.md";
  const suggestion = (version: string): WaitingSuggestion => ({
    note: PRIYA,
    from: "Claude",
    made: "2026-12-01",
    version,
    file,
  });

  it("is refused once the note has changed", async () => {
    expect(await store.approve(suggestion(versionOf("an older text")))).toMatchObject({ ok: false });
    expect(made.trashFile).not.toHaveBeenCalled();
  });

  it("goes to the trash when the note is the one the assistant saw", async () => {
    expect(await store.approve(suggestion(versionOf(NOTE)))).toMatchObject({ ok: true });
    expect(texts.has(PRIYA)).toBe(false);
  });
});

it("a note is parsed again only when it changed, or when a photo came or went", async () => {
  const first = await open();
  store.forget("recipes/Other.md");
  expect(await open()).toBe(first);
  store.forget("photos/priya.jpg");
  expect(await open()).not.toBe(first);
});

it("a note lists the notes that link to it, newest first, with what each says", async () => {
  const notes: [string, string][] = [
    [PRIYA, `${NOTE}\nMe: [[Priya]]\n`],
    ["_suggestions/1.md", "[[Priya]]: a suggestion"],
    ["templates/Person.md", "[[Priya]]: a template"],
    ["people/Tom.md", '---\nkibako: person\nmet: "[[Priya]]"\n---\n'],
    ["ideas.md", '---\nasked_by: "[[Priya]]"\n---\n'],
    ["journal/Sunday.md", "Slow day.\n\n- [[Priya]]\n- Made [[Priya]] a mug\n"],
    ["journal/Monday.md", "Nothing about anyone."],
  ];
  for (const [path, text] of notes) texts.set(path, text);
  made = vaultOf(texts);
  store = new Store(made.app);
  store.hiddenFolders = ["templates"];
  await store.loadTypes();
  const priya = made.vault.getAbstractFileByPath(PRIYA) as InstanceType<typeof TFile>;
  const read = vi.spyOn(made.vault, "cachedRead");
  const { total, items } = await store.linkedTo(priya, 2);
  expect(total).toBe(3);
  expect(items.map((i) => [i.file.path, i.note?.type.id ?? null, i.words])).toEqual([
    ["journal/Sunday.md", null, "Made Priya a mug"],
    ["ideas.md", null, "Asked by"],
  ]);
  expect(read.mock.calls.some(([f]) => f.path === "people/Tom.md")).toBe(false);
  expect((await store.linkedTo(priya, 9)).items[2]).toMatchObject({
    note: { type: { id: "person" } },
    words: "How you met",
  });
});

describe("the journal", () => {
  it("has its own list of the days that link to a note, by date and not by what changed last", async () => {
    texts.set("daily/2026-12-22.md", "Tea with [[Priya]]");
    texts.set("daily/2026-12-24.md", "Rang [[Priya]] about the keys");
    texts.set("daily/2026-12-23.md", "[[Priya]]");
    texts.set("ideas.md", "A mug for [[Priya]]");
    made = vaultOf(texts);
    store = new Store(Object.assign(made.app, { internalPlugins }));
    await store.loadTypes();
    const priya = made.vault.getAbstractFileByPath(PRIYA) as InstanceType<typeof TFile>;
    const { total, items } = await store.daysLinkingTo(priya, 2);
    expect([total, ...items.map(({ day, words }) => [day.date, words])]).toEqual([
      3,
      ["2026-12-24", "Rang Priya about the keys"],
      ["2026-12-23", ""],
    ]);
    expect((await store.linkedTo(priya, 9)).items.map((i) => i.file.path)).toEqual(["ideas.md"]);
    // Without Daily notes there is no journal: they are notes like any other.
    daily.enabled = false;
    expect((await store.daysLinkingTo(priya, 9)).total).toBe(0);
    expect((await store.linkedTo(priya, 9)).total).toBe(4);
  });

  const paths = [
    "daily/2026-12-22.md",
    "daily/2026-12-03.md",
    "daily/2026-13-40.md",
    "daily/plan.md",
    "ideas.md",
  ];
  const daily = { enabled: true, instance: { options: { folder: "daily" } as Record<string, string> } };
  const internalPlugins = { getPluginById: (id: string) => (id === "daily-notes" ? daily : null) };
  beforeEach(() => {
    for (const path of paths) texts.set(path, "## Done\nWords.\n");
    made = vaultOf(texts);
    store = new Store(Object.assign(made.app, { internalPlugins }));
    daily.enabled = true;
    daily.instance.options = { folder: "daily" };
  });
  const dates = () => store.days().map((d) => d.date);
  const others = () => store.otherNotes().map((f) => f.path);

  it("has the notes Daily notes made, newest first, and Other notes has the rest", () => {
    expect(dates()).toEqual(["2026-12-22", "2026-12-03"]);
    expect(others()).toEqual(expect.arrayContaining(["daily/2026-13-40.md", "daily/plan.md", "ideas.md"]));
    expect(others()).not.toContain("daily/2026-12-22.md");
    expect(store.ordinaryNotes()).toHaveLength(store.otherNotes().length + 2);
  });

  it("has a day kept in a category's folder, and the category does not", async () => {
    texts.set("_types/problem.md", readFileSync(resolve(TYPES, "problem.md"), "utf8"));
    for (const path of ["study/2026-12-22.md", "study/Tips.md"]) texts.set(path, "Words.");
    store = new Store(Object.assign(vaultOf(texts).app, { internalPlugins }));
    daily.instance.options = { folder: "study" };
    await store.loadTypes();
    expect(dates()).toEqual(["2026-12-22"]);
    expect(store.listing().categories[0]?.notes.map((f) => f.path)).toEqual(["study/Tips.md"]);
    expect(store.days().map((d) => store.listNameOf(d.file))).toEqual(["Journal"]);
  });

  it("keeps days and hidden folders out of the notes beside a collection", async () => {
    for (const path of ["people/2026-12-22.md", "people/Gifts.md", "people/old/Names.md"])
      texts.set(path, "Words.");
    store = new Store(Object.assign(vaultOf(texts).app, { internalPlugins }));
    daily.instance.options = { folder: "people" };
    store.hiddenFolders = ["people/old"];
    await store.loadTypes();
    const person = store.types.get("person");
    if (!person) throw new Error("no type");
    expect(store.notesBeside(person).map((f) => f.path)).toEqual(["people/Gifts.md"]);
  });

  it("has the scratchpad in no list, however its name is written and whatever is pasted there", async () => {
    expect(store.scratchpad()).toBeNull();
    texts.set("scratchpad.md", "---\nkibako: person\n---\nSee [[Priya]].");
    texts.set("daily/Scratchpad.md", "Words.");
    const { app, vault } = vaultOf(texts);
    store = new Store(Object.assign(app, { internalPlugins }));
    const file = vault.getFileByPath("scratchpad.md");
    if (!file) throw new Error("no file");
    // The real root has the files themselves, as here.
    Object.assign(vault, { getRoot: () => ({ children: vault.getMarkdownFiles() }) });
    await store.loadTypes();
    expect(store.scratchpad()).toBe(file);
    expect(store.linkable().map((l) => l.file.path)).toEqual([PRIYA]);
    expect([store.typeAt(file.path), await store.read(file)]).toEqual([null, null]);
    expect(others()).toContain("daily/Scratchpad.md");
    expect(others()).not.toContain("scratchpad.md");
    expect([store.isOrdinary(file), store.isListedByFolder(file)]).toEqual([false, false]);
  });

  it("only a note that is listed by its folder can be moved to another", async () => {
    for (const path of ["archive/Plan.md", "old/Plan.md"]) texts.set(path, "Words.");
    store = new Store(Object.assign(vaultOf(texts).app, { internalPlugins }));
    store.hiddenFolders = ["old"];
    await store.loadTypes();
    const can = Object.fromEntries(
      made.vault.getMarkdownFiles().map((f) => [f.path, store.isListedByFolder(f)]),
    );
    expect(can).toMatchObject({ [PRIYA]: false, "daily/2026-12-22.md": false, "daily/plan.md": true });
    const at = (path: string) => Object.assign(new TFile(), { path, extension: "md" });
    expect(store.isListedByFolder(at("archive/Plan.md"))).toBe(true);
    expect(store.isListedByFolder(at("old/Plan.md"))).toBe(false);
    // Nor to where it would be a day, or out of sight.
    expect(
      ["daily/2026-12-24.md", "_draft.md", "archive/_draft.md"].map((p) => store.listsByFolder(p)),
    ).toEqual([false, false, true]);
  });

  it("a new day starts from the person's template, with its own date and not today's", async () => {
    texts.set("templates/day.md", "# {{title}}\n{{date:dddd}} {{date}}\n");
    store = new Store(Object.assign(vaultOf(texts).app, { internalPlugins }));
    expect(await store.newDay("2026-12-26")).toEqual({ path: "daily/2026-12-26.md", text: "" });
    daily.instance.options = { folder: "daily/", format: "YYYY/MM-DD", template: "templates/day" };
    expect(await store.newDay("2027-01-01")).toEqual({
      path: "daily/2027/01-01.md",
      text: "# 2027/01-01\nFriday 2027-01-01\n",
    });
    daily.instance.options = { folder: "daily", template: "templates/gone" };
    await expect(store.newDay("2026-12-26")).rejects.toThrow("templates/gone.md");
    daily.enabled = false;
    expect(await store.newDay("2026-12-26")).toBeNull();
  });

  it("follows the settings: another format, or turned off", () => {
    expect(dates()).toHaveLength(2);
    daily.instance.options = { folder: "daily", format: "YYYY-DD-MM" };
    expect(dates()).toEqual(["2026-03-12"]);
    daily.enabled = false;
    expect(dates()).toEqual([]);
    expect(others()).toContain("daily/2026-12-22.md");
  });

  it("leaves out a hidden folder, and reads a day again only when it changed", async () => {
    const [day] = store.days();
    if (!day) throw new Error("no day");
    const read = vi.spyOn(made.vault, "cachedRead");
    expect(await store.partsOf(day)).toEqual([{ heading: "Done", text: "Words." }]);
    await store.partsOf(day);
    expect(read).toHaveBeenCalledTimes(1);
    store.hiddenFolders = ["daily"];
    expect(dates()).toEqual([]);
  });

  it("without a folder of their own they are where Obsidian puts new notes", () => {
    daily.instance.options = {};
    made.app.fileManager.getNewFileParent = () => ({ path: "daily" }) as InstanceType<typeof TFolder>;
    expect(dates()).toEqual(["2026-12-22", "2026-12-03"]);
    made.app.fileManager.getNewFileParent = () => ({ path: "/" }) as InstanceType<typeof TFolder>;
    expect(dates()).toEqual([]);
  });
});

it("lists each ordinary note once: with its collection or category, under Other notes, or nowhere when hidden", async () => {
  texts.set("_types/problem.md", readFileSync(resolve(TYPES, "problem.md"), "utf8"));
  for (const path of ["study/Tips.md", "study/old/Draft.md", "journal/Monday.md"]) texts.set(path, "Words.");
  for (const path of ["people/Gifts.md", "people/old/Names.md"]) texts.set(path, "Words.");
  made = vaultOf(texts);
  store = new Store(made.app);
  store.hiddenFolders = ["study/old"];
  await store.loadTypes();
  const { alone, categories, others } = store.listing();
  expect(alone.map((c) => [c.type.id, c.files.length])).toEqual([["person", 1]]);
  expect(categories.map((c) => [c.name, c.notes.map((f) => f.path)])).toEqual([["Study", ["study/Tips.md"]]]);
  expect(others.map((f) => f.path)).toEqual(["journal/Monday.md"]);
  const notes = [...(categories[0]?.notes ?? []), ...others];
  expect(notes.map((f) => store.listNameOf(f))).toEqual(["Study", "Other notes"]);
  const person = alone[0]?.type;
  if (!person) throw new Error("no type");
  const beside = store.notesBeside(person);
  expect(beside.map((f) => f.path)).toEqual(["people/old/Names.md", "people/Gifts.md"]);
  expect(beside.map((f) => store.listNameOf(f))).toEqual(["People", "People"]);
});

it("takes an archived ordinary note out of its list, except for a page that can show it", async () => {
  texts.set("people/Gifts.md", "Words.");
  texts.set("people/Old.md", "---\narchived: true\n---\nWords.");
  made = vaultOf(texts);
  store = new Store(made.app);
  await store.loadTypes();
  const paths = (archived?: boolean) => store.listing(archived).alone[0]?.notes.map((f) => f.path);
  expect(paths()).toEqual(["people/Gifts.md"]);
  expect(paths(true)).toEqual(["people/Gifts.md", "people/Old.md"]);
});

it("finds the inbox by its name, whatever its capitals, and not when it is hidden or a type's", async () => {
  texts.set("Inbox/Idea.md", "Words.");
  texts.set("Inbox/Old.md", "---\narchived: true\n---\nWords.");
  made = vaultOf(texts);
  store = new Store(made.app);
  await store.loadTypes();
  const { inbox, others } = store.listing();
  expect(inbox.map((f) => [f.path, store.listNameOf(f)])).toEqual([["Inbox/Idea.md", "Inbox"]]);
  expect(others).toEqual([]);
  expect(store.listing(true).inbox).toHaveLength(2);
  expect([store.inboxFolder(), store.inboxToWrite()]).toEqual(["Inbox", "Inbox"]);
  store.hiddenFolders = ["inbox"];
  expect([store.inboxFolder(), store.inboxToWrite()]).toEqual([null, null]);
  expect(store.listing().inbox).toEqual([]);
  store.hiddenFolders = [];
  texts.set(
    "_types/person.md",
    (texts.get("_types/person.md") ?? "").replace("folder: people", "folder: inbox"),
  );
  await store.loadTypes();
  expect([store.inboxFolder(), store.inboxToWrite()]).toEqual([null, null]);
  texts.delete("Inbox/Idea.md");
  texts.delete("Inbox/Old.md");
  // Without the folder there is no inbox to see, but one can be made.
  const without = new Store(vaultOf(texts).app);
  expect([without.inboxFolder(), without.inboxToWrite()]).toEqual([null, "inbox"]);
});

it("the inbox shows the first words of a note, over several lines, and reads it again only when it changed", async () => {
  const path = "inbox/Shopping.md";
  texts.set(path, "---\ntags: [home]\n---\n# Shopping\n\n**Groceries**\n- eggs\n- rice\n");
  made = vaultOf(texts);
  store = new Store(made.app);
  const file = made.vault.getAbstractFileByPath(path) as InstanceType<typeof TFile>;
  const read = vi.spyOn(made.vault, "cachedRead");
  expect(await store.openingOf(file)).toBe("Groceries · eggs · rice");
  await store.openingOf(file);
  expect(read).toHaveBeenCalledTimes(1);
  await made.vault.process(file, () => "Bread");
  expect(await store.openingOf(file)).toBe("Bread");
});
