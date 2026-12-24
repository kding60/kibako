import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { versionOf } from "@core/vault";
import type { App } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadedNote, WaitingSuggestion } from "../src/store.ts";

vi.mock("obsidian", () => ({ TFile: class {} }));
const { TFile } = await import("obsidian");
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
    getAbstractFileByPath: (path: string) => files.get(path) ?? null,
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
  const metadataCache = { getFileCache: () => null, getFirstLinkpathDest: () => null };
  return { app: { vault, fileManager: { trashFile }, metadataCache } as unknown as App, vault, trashFile };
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

  it("anything but a checkbox or a task is refused", async () => {
    const note = await open();
    expect(await store.patch(note.record, "data.name", "Someone else")).toMatchObject({ ok: false });
    expect(texts.get(PRIYA)).toBe(NOTE);
  });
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
