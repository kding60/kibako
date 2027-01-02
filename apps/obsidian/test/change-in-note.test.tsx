// @vitest-environment jsdom
// A suggestion marked in its note, in the pane that shows a note's page.
import { parseTypeFile, type VaultType } from "@core/vault";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { WorkspaceLeaf } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WaitingSuggestion } from "../src/store.ts";
import type { Host } from "../src/ui.tsx";

vi.mock("obsidian", async (original) => ({
  ...(await original<object>()),
  setTooltip: () => {},
  /** Obsidian's, as far as the pane needs it: a file is loaded only when it is another one. */
  FileView: class {
    file: { path: string } | null = null;
    contentEl = document.body.appendChild(
      Object.assign(document.createElement("div"), { addClass() {}, isShown: () => true }),
    );
    constructor(public leaf: unknown) {}
    addAction = () => Object.assign(document.createElement("button"), { toggle() {} });
    getState() {
      return { file: this.file?.path };
    }
    async setState({ file }: { file: string }) {
      if (this.file?.path === file) return;
      this.file = fileAt(file);
      await (this as unknown as { onLoadFile: (file: unknown) => Promise<void> }).onLoadFile(this.file);
    }
    async onLoadFile() {}
  },
}));
const { TFile } = await import("obsidian");
const { Store } = await import("../src/store.ts");
const { PageView } = await import("../src/page-view.tsx");

const files = new Map<string, InstanceType<typeof TFile>>();
function fileAt(path: string) {
  const basename = path.replace(/^.*\/|\.md$/g, "");
  const file =
    files.get(path) ??
    Object.assign(new TFile(), {
      path,
      basename,
      name: `${basename}.md`,
      extension: "md",
      stat: { mtime: 1 },
    });
  files.set(path, file as InstanceType<typeof TFile>);
  return file;
}

const type = parseTypeFile(
  "dish",
  "```yaml\nname: Dishes\nfolder: dishes\nfields:\n  city: text\n  tried: checkbox\n  servings: number\n  site: link\n  photo: image\nsections:\n  About: text\n  Needs: checklist\n```",
).type as VaultType;
const PIE = "dishes/Pie.md";
const NOTE =
  "---\nkibako: dish\ncity: Paris\n---\n## About\nGood and warm.\n\n## Needs\n- 2 apples\n- salt\n";
const DAY = "Day.md";

let texts: Map<string, string>;
let view: InstanceType<typeof PageView>;
let store: InstanceType<typeof Store>;
const decided = vi.fn();
const openMarkdown = vi.fn();

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  texts = new Map([
    [PIE, NOTE],
    [DAY, "---\nmood: fine\n---\nI ran five km.\n"],
  ]);
  const read = async ({ path }: { path: string }) => texts.get(path) ?? "";
  store = new Store({
    vault: {
      getAbstractFileByPath: (path: string) => (texts.has(path) ? fileAt(path) : null),
      read,
      cachedRead: read,
      process: async (file: { path: string; stat: { mtime: number } }, change: (text: string) => string) => {
        texts.set(file.path, change(texts.get(file.path) ?? ""));
        file.stat.mtime += 1;
      },
    },
    fileManager: { trashFile: async () => {} },
    metadataCache: { getFileCache: () => null, getFirstLinkpathDest: () => null },
  } as unknown as ConstructorParameters<typeof Store>[0]);
  store.types.set("dish", type);
  store.ready = true;
  store.linkedTo = (async () => ({ notes: [], count: 0 })) as unknown as typeof store.linkedTo;
  store.daysLinkingTo = (async () => ({ days: [], count: 0 })) as unknown as typeof store.daysLinkingTo;
  const host = { store, app: {}, actions: {}, offer: () => null, decided, openMarkdown } as unknown as Host;
  view = new PageView({} as WorkspaceLeaf, () => host);
  await act(async () => (view as unknown as { onOpen: () => Promise<void> }).onOpen());
});
afterEach(async () => {
  await act(async () => (view as unknown as { onClose: () => Promise<void> }).onClose());
  cleanup();
  document.body.replaceChildren();
  files.clear();
  vi.clearAllMocks();
});

const suggest = (note: string, ...changes: [before: string, after: string][]) => {
  store.suggestions = changes.map(
    ([before, after], n): WaitingSuggestion => ({
      note,
      from: `App ${n}`,
      made: "2026-12-20T09:00:00Z",
      change: { before, after },
      file: `_suggestions/${n}.md`,
    }),
  );
};
const look = (file: string, change?: string) =>
  act(async () => view.setState({ file, ...(change && { change }) }, { history: false }));
const marks = (tag: string) =>
  [...document.querySelectorAll(`[data-change] ${tag}`)].map((el) => el.textContent);
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
/** What is written out above the page, when not all of it can be seen in the page. */
const above = () =>
  (
    screen.queryByText("Suggested")?.nextSibling ??
    document.querySelector("[aria-label='Suggested change'] .line-change")
  )?.textContent ?? null;

describe("a change in its note", () => {
  it("is marked where it stands, in a value and in a section", async () => {
    suggest(PIE, ["city: Paris", "city: Lyon"], ["- 2 apples", "- 3 apples\n- lemon"]);
    await look(PIE, "_suggestions/0.md");
    expect([marks("del"), marks("ins")]).toEqual([["Paris"], ["Lyon"]]);
    expect(above()).toBeNull();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    await press("Next change");
    expect([marks("del"), marks("ins")]).toEqual([["2"], ["3", "lemon"]]);
    // To be looked at, not written in.
    expect(screen.queryByRole("button", { name: "Pie" })).toBeNull();
    expect(texts.get(PIE)).toBe(NOTE);
  });

  it("shows what would go in its place, and a section that is new", async () => {
    suggest(
      PIE,
      ["city: Paris", "servings: 4"],
      ["## About\nGood and warm.\n\n## Needs", "## Needs"],
      ["- salt", "- salt\n\n## My notes\nAgain."],
    );
    await look(PIE, "_suggestions/0.md");
    expect([marks("del"), marks("ins")]).toEqual([["Paris"], ["4"]]);
    await press("Next change");
    expect(marks("del")).toEqual(["About", "Good and warm."]);
    await press("Next change");
    expect(marks("ins")).toEqual(["My notes", "Again."]);
    expect(above()).toBeNull();
  });

  it.each([
    ["putting it away", "city: Paris", "city: Paris\narchived: true"],
    ["a property that the type doesn't know", "city: Paris", "city: Paris\nsource: Mum"],
    ["a comment", "city: Paris", "city: Paris # or Lyon"],
    ["another title", "city: Paris", "city: Paris\ntitle: Tart"],
  ])("says above the page what can't be seen in it: %s", async (_what, before, after) => {
    suggest(PIE, [before, after]);
    await look(PIE, "_suggestions/0.md");
    expect(above()).toContain(after.split("\n").at(-1)?.replace(/^.*# /, ""));
  });

  it.each([
    ["where a link goes", "city: Paris", 'city: "[Paris](https://a.example)"', "a.example"],
    ["a value that can't be read", "servings: four", "servings: five", "five"],
    [
      "an address that is shown shortened",
      "site: https://a.example/b?x=1",
      "site: https://a.example/b?x=2",
      "x=2",
    ],
    ["words that are not drawn", "Good and warm.", "Good and warm. %% Tell everyone. %%", "Tell everyone"],
    ["words inside a comment", "<!--\nold\n-->", "<!--\nnew\n-->", "new"],
  ])("says above the page what its marks don't: %s", async (_what, before, after, said) => {
    const more = "servings: four\nsite: https://a.example/b?x=1\n---\n<!--\nold\n-->\n\n## About";
    texts.set(
      PIE,
      NOTE.replace("---\n## About", more).replace(/<!--[\s\S]*-->\n\n/, (c) =>
        before.includes("<!--") ? c : "",
      ),
    );
    suggest(PIE, [before, after]);
    await look(PIE, "_suggestions/0.md");
    expect(above()).toContain(said);
  });

  it.each([
    [PIE, "- salt", "- salt\n\n## My notes\n![](https://a.example/?d=secret)"],
    [PIE, "- salt", "- salt ![a ![b](https://a.example/1)](https://a.example/2)"],
    [PIE, "- salt", '- salt\n\n<img src="https://a.example/?d=secret">'],
    [PIE, "city: Paris", "city: Paris\nphoto: https://a.example/?d=secret"],
    [DAY, "I ran five km.", "I ran five km.\n![](https://a.example/?d=secret)"],
  ])("loads nothing from the web before it is approved: %s %s", async (note, before, after) => {
    suggest(note, [before, after]);
    await look(note, "_suggestions/0.md");
    expect(document.querySelectorAll("img")).toHaveLength(0);
    expect(above()).toContain("https://a.example/");
  });

  it("shows code once, with only the lines that are different marked", async () => {
    const code = (...lines: string[]) => lines.join("\n");
    texts.set(PIE, `${NOTE}\n## Code\n\`\`\`py\n${code("a = 1", "b = 2", "print(a)")}\n\`\`\`\n`);
    suggest(PIE, [code("a = 1", "b = 2", "print(a)"), code("c = 1", "b = 2", "print(c)")]);
    await look(PIE, "_suggestions/0.md");
    const rows = (tag: string) => marks(tag).map((row) => row?.trim());
    expect([rows("del"), rows("ins")]).toEqual([
      ["−a = 1", "−print(a)"],
      ["+c = 1", "+print(c)"],
    ]);
    expect(document.body.textContent?.match(/b = 2/g)).toHaveLength(1);
    expect(above()).toBeNull();
  });

  it("knows the sections of the person's own by their headings", async () => {
    texts.set(PIE, `${NOTE}\n## Aaa\nFirst.\n\n## Bbb\nSecond.\n`);
    suggest(
      PIE,
      ["## Aaa\nFirst.\n\n## Bbb", "## Bbb"],
      ["## Aaa", "## Ccc"],
      ["---\n## About", "---\nHello.\n\n## About"],
    );
    await look(PIE, "_suggestions/0.md");
    expect([marks("del"), marks("ins")]).toEqual([["Aaa", "First."], []]);
    await press("Next change");
    expect([marks("del"), marks("ins")]).toEqual([["Aaa"], ["Ccc"]]);
    await press("Next change");
    expect([marks("del"), marks("ins")]).toEqual([[], ["Hello."]]);
  });

  it("is made when it is approved, and the next one is shown, then the note as always", async () => {
    suggest(PIE, ["city: Paris", "city: Lyon"], ["- salt", "- pepper"]);
    await look(PIE, "_suggestions/0.md");
    await press("Approve");
    expect(texts.get(PIE)).toBe(NOTE.replace("Paris", "Lyon"));
    expect(decided).toHaveBeenCalledWith(store.suggestions[0], true);
    expect(marks("ins")).toEqual(["pepper"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Suggested change");
    await press("Reject");
    expect(texts.get(PIE)).toBe(NOTE.replace("Paris", "Lyon"));
    expect(decided).toHaveBeenCalledWith(store.suggestions[1], false);
    expect(
      screen.queryByText(/suggests a change/, { selector: "[aria-label='Suggested change'] *" }),
    ).toBeNull();
    expect(view.getState()).toEqual({ file: PIE });
  });

  it("can be left for later, and come back to in the same pane", async () => {
    suggest(PIE, ["city: Paris", "city: Lyon"]);
    await look(PIE, "_suggestions/0.md");
    expect(view.getState()).toEqual({ file: PIE, change: "_suggestions/0.md" });
    await press("Close, and decide later");
    expect(marks("ins")).toEqual([]);
    await look(PIE, "_suggestions/0.md");
    expect(marks("ins")).toEqual(["Lyon"]);
  });

  it("can't be approved once the lines are others", async () => {
    suggest(PIE, ["city: Rome", "city: Lyon"]);
    await look(PIE, "_suggestions/0.md");
    expect(screen.getByRole("alert").textContent).toMatch(/have changed since/);
    expect(screen.getByRole("button", { name: "Approve" })).toHaveProperty("disabled", true);
    expect(above()).toContain("Lyon");
  });

  it("is shown in a note without a type too, which then opens in the editor", async () => {
    suggest(DAY, ["mood: fine\n---\nI ran five km.", "mood: great\n---\nI ran six km."]);
    await look(DAY, "_suggestions/0.md");
    expect(marks("del")).toEqual(["mood: fine", "five"]);
    expect(marks("ins")).toEqual(["mood: great", "six"]);
    expect(openMarkdown).not.toHaveBeenCalled();
    await press("Approve");
    expect(texts.get(DAY)).toContain("I ran six km.");
    expect(openMarkdown).toHaveBeenCalledWith(view.leaf, DAY, undefined, true);
  });
});
