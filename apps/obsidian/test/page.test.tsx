// @vitest-environment jsdom
// A note's page over a vault in memory: what is written while the file changes under it.
import { parseTypeFile, type VaultType } from "@core/vault";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const { EditorView } = await import("@codemirror/view");
const { Notice, TFile } = await import("obsidian");
const { Store } = await import("../src/store.ts");
const { NotePage, Root } = await import("../src/ui.tsx");

const type = parseTypeFile(
  "dish",
  "```yaml\nname: Dishes\nfolder: dishes\nfields:\n  city: text\nsections:\n  About: text\n  Needs: checklist\n```",
).type as VaultType;
const NOTE = "---\nkibako: dish\ncity: Paris\n---\n## About\nold words\n\n## Needs\n- a\n";

beforeEach(() => {
  notices.length = 0;
  // Not in jsdom: how wide words are.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

async function open(note: string) {
  let text = note;
  let mtime = 1;
  const file = Object.assign(new TFile(), {
    path: "dishes/Pie.md",
    name: "Pie.md",
    basename: "Pie",
    extension: "md",
    stat: { mtime, ctime: 0, size: 0 },
  });
  const at = (path: string) => (path === file.path ? file : null);
  const store = new Store({
    vault: {
      getAbstractFileByPath: at,
      getFileByPath: at,
      read: async () => text,
      cachedRead: async () => text,
      process: async (_file: unknown, change: (text: string) => string) => {
        text = change(text);
      },
    },
    metadataCache: { getFileCache: () => null, getFirstLinkpathDest: () => null },
  } as unknown as ConstructorParameters<typeof Store>[0]);
  store.types.set("dish", type);
  store.ready = true;
  const host = { store, app: {}, actions: {}, offer: () => null } as unknown as Parameters<
    typeof Root
  >[0]["host"];
  const drawn = async () => {
    file.stat.mtime = ++mtime;
    const read = (await store.read(file)) as Parameters<typeof NotePage>[0]["note"];
    return (
      <Root host={host} path={file.path}>
        <NotePage host={host} note={read} edit={() => {}} />
      </Root>
    );
  };
  const page = render(await drawn());
  return {
    text: () => text,
    file,
    /** The file is something else now, from another device. */
    changed: async (next: string) => {
      text = next;
      const el = await drawn();
      await act(async () => page.rerender(el));
    },
  };
}
const notices = (Notice as unknown as { said: string[] }).said;
const editor = () => {
  const el = document.querySelector<HTMLElement>(".cm-editor");
  return el && EditorView.findFromDOM(el);
};
const words = () => editor()?.state.doc.toString();
const write = (insert: string) =>
  act(async () => {
    const view = editor();
    view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } });
  });
const leave = () => act(async () => editor()?.contentDOM.blur());
const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe("a section somebody else changed while it was written", () => {
  it("shows theirs, and what is kept of it", async () => {
    const note = await open(NOTE);
    await press("Edit About");
    await write("## About\nmine");
    await note.changed(NOTE.replace("old words", "THEIRS"));
    await leave();
    expect(screen.getByRole("alert").textContent).toContain("THEIRS");
    // Not left behind for another section.
    await press("Edit Needs");
    expect(words()).toBe("## About\nmine");
    await press("Keep the other");
    expect(screen.getByText("THEIRS")).toBeTruthy();
    await press("Edit About");
    expect(words()).toBe("## About\nTHEIRS");
  });

  it("is only looked at, and stays theirs", async () => {
    const note = await open(NOTE);
    await press("Edit About");
    await note.changed(NOTE.replace("old words", "THEIRS"));
    await leave();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(note.text()).toContain("THEIRS");
    expect(screen.getByText("THEIRS")).toBeTruthy();
  });

  it("goes on in a file that got another name", async () => {
    const note = await open(NOTE);
    await press("Edit About");
    await write("## About\nmine");
    Object.assign(note.file, { path: "dishes/Tart.md", name: "Tart.md", basename: "Tart" });
    await note.changed(note.text());
    expect(words()).toBe("## About\nmine");
    await leave();
    expect(note.text()).toBe(NOTE.replace("old words", "mine"));
  });
});

it("puts a section back that is gone, with the one heading it has", async () => {
  const note = await open(NOTE);
  await press("Edit About");
  await write("## About\nmine");
  await note.changed("---\nkibako: dish\n---\n## Needs\n- a\n");
  await leave();
  await press("Keep what I wrote");
  expect(note.text()).toBe("---\nkibako: dish\n---\n## About\nmine\n\n## Needs\n- a\n");
});

it("opens the section that was pressed when the one before takes its name", async () => {
  const note = await open("---\nkibako: dish\n---\n## Mine\nfoo\n\n## Other\nbar\n");
  await press("Edit Mine");
  await write("");
  await press("Edit Other");
  expect(words()).toBe("## Other\nbar");
  await write("## Other\nmore");
  await leave();
  expect(note.text()).toBe("---\nkibako: dish\n---\n## Other\nmore\n");
});

describe("going to the chat in the middle of writing", () => {
  const beside = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    document.body.append(el);
    return el;
  };
  const goTo = (el: Element | null) => act(async () => (el as HTMLElement).focus());
  const chat = () => beside('<div data-type="kibako-ask"><p>Hi</p><textarea></textarea></div>');

  it("saves, and leaves the words open where they were", async () => {
    const { text, changed } = await open(NOTE);
    await press("Edit About");
    const view = editor();
    await write("## About\nnew words");
    await goTo(chat().querySelector("textarea"));
    expect(text()).toContain("## About\nnew words\n");
    // Its own words come back from the file.
    await changed(text());
    expect(editor()).toBe(view);
    await act(async () => view?.focus());
    await write("## About\nnewer words");
    await leave();
    expect(text()).toContain("## About\nnewer words\n");
    expect(editor()).toBeNull();
  });

  it("shows the page again when the note is changed from there", async () => {
    const { text, changed } = await open(NOTE);
    await press("Edit About");
    await write("## About\nnew words");
    await goTo(chat().querySelector("textarea"));
    await changed(text().replace("Paris", "Rome"));
    expect(editor()).toBeNull();
    expect(screen.getByText("Rome")).toBeTruthy();
    expect(screen.getByText("new words")).toBeTruthy();
  });

  it("closes them once the person goes anywhere else", async () => {
    await open(NOTE);
    const other = beside("<button>Other</button>").firstElementChild;
    await press("Edit About");
    await goTo(chat().querySelector("textarea"));
    expect(editor()).not.toBeNull();
    await goTo(other);
    expect(editor()).toBeNull();
  });

  it("a press on plain words there is no different, and Escape still ends the writing", async () => {
    await open(NOTE);
    const words = chat().querySelector("p") as HTMLElement;
    await press("Edit About");
    fireEvent.pointerDown(words);
    await leave();
    fireEvent.pointerUp(words);
    expect(editor()).not.toBeNull();
    await act(async () => editor()?.focus());
    await leave();
    expect(editor()).toBeNull();
  });
});

it("a heading of the type is written like one of the person's own", async () => {
  const note = await open(NOTE.replace("## Needs\n- a\n", ""));
  await act(async () => void fireEvent.click(screen.getByRole("heading", { name: "About" })));
  expect(words()).toBe("## About\nold words");
  expect(screen.queryByRole("heading", { name: "About" })).toBeNull();
  await write("## Story\nold words");
  await leave();
  expect(note.text()).toContain("---\n## Story\nold words\n");
  expect(screen.getByRole("heading", { name: "Story" })).toBeTruthy();
});

it("writes the heading over a list, and tells what another one loses", async () => {
  const note = await open(NOTE);
  await act(async () => {
    fireEvent.click(screen.getByRole("heading", { name: "Needs" }));
  });
  expect(words()).toBe("## Needs\n- a");
  await write("## Needs too\n- a\n- b");
  await leave();
  expect(note.text()).toBe(NOTE.replace("## Needs\n- a", "## Needs too\n- a\n- b"));
  expect(notices).toEqual([expect.stringContaining("“Needs” is not called that any more")]);
});
