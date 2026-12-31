// @vitest-environment jsdom
// What Kibako AI sends, and what it makes of the answer.
import { parseTypeFile, type VaultType } from "@core/vault";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blocksOf, spansOf } from "../src/ask/answer-text.ts";
import type { Listener, Model } from "../src/ask/claude.ts";
import type { FileBlock } from "../src/ask/files.ts";
import { type Kept, MOST, titleOf, whenOf } from "../src/ask/history.ts";
import { listInWords, noteInWords, type OpenNow } from "../src/ask/open-now.ts";
import { named } from "../src/ask/places.ts";

const PLACES = named([
  {
    kind: "folder",
    path: "journal",
    also: [],
    about: "2 notes",
    icon: "folder",
    archived: false,
    changed: 1,
  },
  { kind: "note", path: "dishes/Pie.md", also: [], about: "Dishes", icon: "x", archived: false, changed: 2 },
  { kind: "note", path: "dishes/Tart.md", also: [], about: "Dishes", icon: "x", archived: false, changed: 3 },
]);

const { Ask, rowsOf } = await import("../src/ask/ask.tsx");
const { Asking } = await import("../src/ask/asking.ts");
const { Root } = await import("../src/ui.tsx");

const type = parseTypeFile(
  "dish",
  "```yaml\nname: Dishes\nfolder: dishes\nfields:\n  city: text\n  stars: rating\n  photo: image\npage:\n  ask: [Explain this, { label: Log it, say: 'I ate this:', finish: true }]\n```",
).type as VaultType;
const PIE: OpenNow = { kind: "note", path: "dishes/Pie.md", title: "Pie", type };
const DAY: OpenNow = { kind: "ordinary", path: "journal/2026-12-26.md", title: "2026-12-26" };

const copyOf = <Of,>(value: Of): Of =>
  Array.isArray(value)
    ? (value.map(copyOf) as Of)
    : value !== null && typeof value === "object" && !(value instanceof Blob)
      ? (Object.fromEntries(Object.entries(value).map(([key, one]) => [key, copyOf(one)])) as Of)
      : value;

/** What a computer keeps between two runs of the plugin. */
function computer() {
  const chats = new Map<string, Kept>();
  const records = new Set<string>();
  let last: string | null = null;
  let isOn = true;
  return {
    chats,
    records,
    set: (on: boolean) => {
      isOn = on;
    },
    parts: {
      recalls: (session) => records.has(session),
      forget: (session) => void records.delete(session),
      keeps: () => isOn,
      history: {
        all: async () => [...chats.values()],
        // Not `structuredClone`, which knows no files of jsdom.
        put: async (chat) => void chats.set(chat.id, copyOf(chat)),
        remove: async (ids) => {
          for (const id of ids) chats.delete(id);
        },
      },
      lastChat: () => last,
      keepLast: (id) => {
        last = id;
      },
    } satisfies Partial<ConstructorParameters<typeof Asking>[0]>,
  };
}

function setUp(first: OpenNow | null, on = computer()) {
  let open = first;
  let unreadable = false;
  let to: Listener = { line: () => {}, gone: () => {} };
  const sent: string[] = [];
  const sentFiles: string[][] = [];
  const connection = {
    send: (text: string, files: readonly FileBlock[]) => {
      sent.push(text);
      sentFiles.push(files.map((file) => (file.type === "document" ? file.title : file.source.data)));
      if (written !== null) on.records.add(written);
    },
    run: vi.fn(() => {
      if (written !== null) on.records.add(written);
    }),
    stop: vi.fn(),
    use: vi.fn(),
    close: vi.fn(),
  };
  let written: string | null = null;
  let model = "sonnet";
  let models: Model[] | null = null;
  const refused = vi.fn();
  const connects = vi.fn();
  const places = vi.fn(() => PLACES);
  const vault: ConstructorParameters<typeof Asking>[0] = {
    openNow: () => open,
    mayHave: () => false,
    inWords: async (it) => {
      if (unreadable) throw new Error("gone");
      return { words: noteInWords(it, `text of ${it.title}`), about: it.title };
    },
    places,
    placeInWords: async ({ path, name }) => {
      if (gone.has(path)) throw new Error("gone");
      return { words: `<added path="${path}">`, about: name };
    },
    waits: async (file) => !gone.has(file),
    model: () => model,
    keepModel: (next) => {
      model = next;
    },
    models: () => models,
    keepModels: (next) => {
      models = next;
    },
    refused,
    openAt: (path) => [PIE, DAY].find((one) => one.path === path) ?? null,
    ...on.parts,
    connect: async (listener, session) => {
      connects(session, session !== null && on.records.has(session));
      // Claude Code writes its record with the first question; here it is there at once.
      if (session !== null) written = session;
      to = listener;
      return connection;
    },
  };
  const asking = new Asking(vault);
  const gone = new Set<string>();
  const store = {
    suggestions: [] as object[],
    typeAt: () => type,
    approve: vi.fn(async () => ({ ok: true })),
    reject: async () => {},
  };
  const host = { store, app: {}, actions: {}, openSettings: () => {} } as unknown as Parameters<
    typeof Root
  >[0]["host"];
  const draw = () => (
    <Root host={host} path="">
      <Ask host={host} asking={asking} open={open} />
    </Root>
  );
  const page = render(draw());
  return {
    on,
    asking,
    vault,
    places,
    connects,
    say: (line: object) => to.line(line as Parameters<Listener["line"]>[0]),
    refused,
    decidedElsewhere: gone,
    unreadable: () => {
      unreadable = true;
    },
    sent,
    sentFiles,
    store,
    connection,
    line: (line: object) => act(async () => to.line(line as Parameters<Listener["line"]>[0])),
    gone: (why: string) => act(async () => to.gone(why)),
    redraw: () => act(async () => page.rerender(draw())),
    goTo: async (next: OpenNow | null) => {
      open = next;
      await act(async () => page.rerender(draw()));
    },
  };
}
type Panel = ReturnType<typeof setUp>;
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Ask Kibako AI");
const type_ = (text: string) => fireEvent.change(box(), { target: { value: text } });
const enter = (more = {}) => act(async () => void fireEvent.keyDown(box(), { key: "Enter", ...more }));
const ask = async (text: string) => {
  type_(text);
  await enter();
};
/** What Claude Code says when it starts. */
const canDo = (panel: Panel, commands = ["compact", "context", "usage"]) =>
  act(async () => {
    await panel.asking.chat.warm();
    const models = [
      { value: "default", displayName: "Default (recommended)", description: "Opus 9 · For complex work" },
      { value: "sonnet", displayName: "Sonnet", description: "Sonnet 9 · For simpler tasks" },
      { value: "opus", displayName: "Opus", description: "Opus 9 · For complex work" },
    ];
    const response = { models, commands: commands.map((name) => ({ name })) };
    const line = { subtype: "success", request_id: "start-1", response };
    panel.say({ type: "control_response", response: line });
  });
const done = (panel: Panel) =>
  panel.line({ type: "result", subtype: "success", is_error: false, result: "" });
const says = (panel: Panel, text: string) =>
  panel.line({ type: "assistant", message: { content: [{ type: "text", text }] } });
async function calls(panel: Panel, name: string, input: object, result: string) {
  await panel.line({
    type: "assistant",
    message: { content: [{ type: "tool_use", id: name, name: `mcp__kibako__${name}`, input }] },
  });
  await panel.line({
    type: "user",
    message: {
      content: [{ type: "tool_result", tool_use_id: name, content: [{ type: "text", text: result }] }],
    },
  });
}
const again = () => screen.queryByRole("button", { name: "Ask again" });
const pressAgain = () => act(async () => void fireEvent.click(again() as HTMLElement));
const waitsIn = (n: number) =>
  `Not changed yet: it changes what is already there, so it waits for the user in _suggestions/${n}.md. Tell them.`;
// jsdom lays nothing out, so nothing ever changes size.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
afterEach(cleanup);

describe("what is sent", () => {
  it("the open note goes along once, and again only when it is another", async () => {
    const panel = setUp(PIE);
    await ask("What is this?");
    expect(panel.sent[0]).toMatch(
      /^<today>\d{4}-\d\d-\d\d<\/today>\n\n<open kind="note" path="dishes\/Pie.md" type="dish">\ntext of Pie\n<\/open>\n\nWhat is this\?$/,
    );
    expect(box().value).toBe("");
    await done(panel);
    await ask("And who made it?");
    expect(panel.sent[1]).toBe("And who made it?");
    await done(panel);
    await panel.goTo(null);
    await ask("And now?");
    expect(panel.sent[2]).toContain("<open>nothing that is shared with you</open>");
    expect(panel.sent[2]).not.toContain("Pie");
  });

  it("a note without a type stays out until the person shares it, and a typed one can be left out", async () => {
    const panel = setUp(DAY);
    expect(screen.getByText("Share 2026-12-26")).toBeTruthy();
    await ask("Hello");
    expect(panel.sent[0]).not.toMatch(/2026-12-26\.md|text of/);
    await done(panel);
    fireEvent.click(screen.getByRole("button", { name: /^2026-12-26 does not go along/ }));
    await ask("Now?");
    expect(panel.sent[1]).toContain("text of 2026-12-26");
    await done(panel);
    await panel.goTo(PIE);
    fireEvent.click(screen.getByRole("button", { name: /^Pie goes along/ }));
    expect(screen.queryByRole("button", { name: "Explain this" })).toBeNull();
    await ask("Still?");
    expect(panel.sent[2]).not.toContain("Pie");
  });

  it("a note without a type goes along like any other when the person lets it have those", async () => {
    const panel = setUp(DAY);
    panel.vault.mayHave = (path) => path === DAY.path;
    await panel.redraw();
    await ask("Hello");
    expect(panel.sent[0]).toContain("text of 2026-12-26");
    await done(panel);
    fireEvent.click(screen.getByRole("button", { name: /^2026-12-26 goes along/ }));
    await ask("Now?");
    expect(panel.sent[1]).not.toContain("text of");
  });

  it("Enter sends, but not with Shift, while a word is composed, or with nothing written", async () => {
    const panel = setUp(null);
    type_("half");
    await enter({ shiftKey: true });
    await enter({ isComposing: true });
    type_("  ");
    await enter();
    expect(panel.sent).toEqual([]);
  });

  it("a type's buttons send their words, or leave them for the person to finish", async () => {
    const panel = setUp(PIE);
    fireEvent.click(screen.getByRole("button", { name: "Log it…" }));
    expect(box().value).toBe("I ate this: ");
    // What was written before the button was pressed is kept.
    type_("two slices");
    fireEvent.click(screen.getByRole("button", { name: "Log it…" }));
    expect(box().value).toBe("I ate this: two slices");
    expect(panel.sent).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Explain this" })));
    expect(panel.sent[0]).toMatch(/\n\nExplain this$/);
  });

  it("an @ finds notes and folders, and what is chosen goes along while its name is in the words", async () => {
    const panel = setUp(PIE);
    const offered = () => screen.queryAllByRole("option").map((o) => o.textContent);
    type_("Compare it with @");
    expect(offered()).toEqual(["TartDishes", "PieDishes", "journal/2 notes"]);
    type_("Compare it with @ta");
    expect(offered()).toEqual(["TartDishes"]);
    expect(panel.places).toHaveBeenCalledTimes(1);
    await enter();
    expect(box().value).toBe("Compare it with @Tart ");
    expect(offered()).toEqual([]);
    expect(panel.sent).toEqual([]);
    type_("Compare it with @Tart and @jour");
    fireEvent.keyDown(box(), { key: "Tab" });
    // Named, but not chosen from the list.
    type_(`${box().value}and @Pie`);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.getAllByRole("button", { name: /goes along with your question/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: /^journal\/ goes along/ }));
    expect(box().value).toBe("Compare it with @Tart and and @Pie");
    await ask("Compare it with @Tart");
    expect(panel.sent[0]).toMatch(/<\/open>\n\n<added path="dishes\/Tart.md">\n\nCompare it with @Tart$/);
    expect(panel.sent[0]).not.toContain("journal");
    expect(screen.getByText("About Pie, Tart")).toBeTruthy();
    await done(panel);
    // It has it already.
    await ask("And @Tart again?");
    expect(panel.sent[1]).toBe("And @Tart again?");
  });

  it("the open note is not added twice, and one that is gone says so", async () => {
    const panel = setUp(PIE);
    for (const place of PLACES) panel.asking.pick(place);
    await ask("What is @Pie?");
    expect(panel.sent[0]).not.toContain("<added");
    await done(panel);
    panel.decidedElsewhere.add("dishes/Tart.md");
    await ask("And @Tart?");
    expect(screen.getByRole("alert").textContent).toContain("“Tart” could not be read");
    expect(panel.sent).toHaveLength(1);
  });

  it("a question that is left while its notes are read never comes into the next chat", async () => {
    const panel = setUp(PIE);
    let read = () => {};
    panel.vault.placeInWords = () =>
      new Promise((done) => {
        read = () => done({ words: "<added>", about: "Tart" });
      });
    for (const place of PLACES) panel.asking.pick(place);
    await act(async () => panel.asking.chat.warm());
    await ask("All of @Tart");
    // It shows, and can be stopped.
    expect(screen.getByText("Thinking…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByText("Stopped.")).toBeTruthy();
    expect(panel.connection.stop).not.toHaveBeenCalled();
    await act(async () => read());
    await ask("More of @Tart");
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await act(async () => read());
    expect(panel.sent).toEqual([]);
    expect(panel.asking.known).toEqual([]);
    await ask("One");
    expect(panel.sent).toHaveLength(1);
    expect(panel.sent[0]).toContain("text of Pie");
  });

  it("a note that was changed and changed back is told each time", async () => {
    const panel = setUp(null);
    for (const place of PLACES) panel.asking.pick(place);
    for (const [at, text] of ["A", "A", "B", "A"].entries()) {
      panel.vault.placeInWords = async () => ({ words: `<added>${text}`, about: "Tart" });
      await ask(`Look at @Tart ${at}`);
      await done(panel);
    }
    expect(panel.sent.map((s) => /<added>./.exec(s)?.[0])).toEqual([
      "<added>A",
      undefined,
      "<added>B",
      "<added>A",
    ]);
  });

  it("nothing is said to go along with a command, or to stay out of a folder that has it", async () => {
    const panel = setUp(DAY);
    for (const place of PLACES) panel.asking.pick(place);
    const chip = () => screen.queryByRole("button", { name: /^Tart goes along/ });
    type_("See @Tart");
    expect(chip()).toBeTruthy();
    type_("/compact keep @Tart");
    expect(chip()).toBeNull();
    expect(screen.getByText("Share 2026-12-26")).toBeTruthy();
    type_("All of @journal/");
    expect(screen.queryByText("Share 2026-12-26")).toBeNull();
  });

  it("the caret stays where the person writes after a name was chosen that was written out", async () => {
    setUp(null);
    type_("@Tart ");
    await enter();
    expect(box().value).toBe("@Tart ");
    type_("@Tart i");
    expect(box().selectionStart).toBe("@Tart i".length);
  });

  it("notes can be added with a button, which writes an @ where the caret was", async () => {
    setUp(null);
    type_("Look at this");
    fireEvent.click(screen.getByRole("button", { name: "Add to your question" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Notes or folders" }));
    expect(box().value).toBe("Look at this @");
    expect(document.activeElement).toBe(box());
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("the up arrow brings the last question back, and Escape stops the answer", async () => {
    const panel = setUp(null);
    await ask("One");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(panel.connection.stop).toHaveBeenCalled();
    await done(panel);
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(box().value).toBe("One");
    type_("One more");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(box().value).toBe("One more");
  });

  it("another model goes on with the chat, and the one before comes back when it can't be had", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await done(panel);
    await canDo(panel);
    const button = () => screen.getByRole("button", { name: /Change model/ });
    expect(button().textContent).toBe("Sonnet 9");
    await act(async () => void fireEvent.click(button()));
    await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: /^Opus/ })));
    expect(button().textContent).toBe("Opus 9");
    expect(panel.connection.use).toHaveBeenCalledWith("opus");
    await ask("Two");
    expect(panel.sent[1]).toBe("Two");
    const answers = (subtype: string) =>
      panel.line({ type: "control_response", response: { subtype, request_id: "model-1" } });
    await act(async () => panel.asking.use("haiku"));
    await answers("error");
    expect(panel.refused).toHaveBeenCalledWith("Opus 9");
    expect(panel.asking.model).toBe("haiku");
    await answers("error");
    expect(button().textContent).toBe("Sonnet 9");
    expect(panel.refused).toHaveBeenCalledWith("Opus 9");
  });

  it("the models are those Claude Code names, and one that is gone from them is not kept", async () => {
    const panel = setUp(null);
    panel.asking.use("fable");
    type_("H");
    await canDo(panel);
    const button = screen.getByRole("button", { name: /Change model/ });
    expect(button.textContent).toBe("Sonnet 9");
    expect(panel.connection.use).toHaveBeenCalledWith("sonnet");
    await act(async () => void fireEvent.click(button));
    expect(screen.getAllByRole("menuitemradio").map((m) => m.textContent)).toEqual([
      "Default · Opus 9 · For complex work",
      "Sonnet 9 · For simpler tasks",
      "Opus 9 · For complex work",
    ]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^Sonnet/ }));
    // Kept, so that the next start knows them at once.
    expect(new Asking(panel.vault).nameOf("sonnet")).toBe("Sonnet 9");
  });

  it("a slash offers the type's buttons and the few commands that mean something here", async () => {
    const panel = setUp(PIE);
    const offered = () => screen.queryAllByRole("option").map((o) => o.firstElementChild?.textContent);
    type_("/");
    expect(offered()).toEqual(["/explain-this", "/log-it", "/history", "/model", "/usage"]);
    await canDo(panel, ["compact", "context", "init"]);
    expect(offered()).toEqual(["/explain-this", "/log-it", "/history", "/model"]);
    await enter();
    expect(panel.sent[0]).toMatch(/\n\nExplain this$/);
    type_("/");
    expect(offered()).toEqual([
      "/explain-this",
      "/log-it",
      "/new",
      "/history",
      "/model",
      "/compact",
      "/context",
    ]);
    type_("/it");
    expect(offered()).toEqual(["/log-it"]);
    fireEvent.keyDown(box(), { key: "Tab" });
    expect(box().value).toBe("I ate this: ");
    type_("/no such thing");
    expect(offered()).toEqual([]);
    type_("1/2");
    expect(offered()).toEqual([]);
  });

  it("the arrows go through the commands, and Escape puts them away without stopping the answer", async () => {
    const panel = setUp(PIE);
    await canDo(panel);
    await ask("One");
    type_("/");
    const now = () => screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");
    expect(now()?.textContent).toContain("/explain-this");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(now()?.textContent).toContain("/usage");
    expect(box().getAttribute("aria-activedescendant")).toBe(now()?.id);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(panel.connection.stop).not.toHaveBeenCalled();
    type_("/mod");
    await enter();
    expect(box().value).toBe("/model ");
    expect(now()?.textContent).toMatch(/^Sonnet 9/);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    await enter();
    expect(panel.asking.model).toBe("opus");
    expect(box().value).toBe("");
  });

  it("Claude Code's commands go as they are, and the open note goes again once the chat is summed up", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await done(panel);
    await ask("/compact keep the dates");
    expect(panel.connection.run).toHaveBeenCalledWith("compact", "keep the dates");
    await panel.line({ type: "system", subtype: "status", status: "compacting" });
    expect(await screen.findByText("Summing up the chat…")).toBeTruthy();
    await panel.line({ type: "system", subtype: "compact_boundary" });
    await done(panel);
    expect(screen.getByText(/^Summed up what was said/)).toBeTruthy();
    expect(panel.sent).toHaveLength(1);
    await ask("Two");
    expect(panel.sent[1]).toContain("text of Pie");
    await done(panel);
    await ask("/usage");
    await says(panel, "Current week: 9% used\n\nWhat's contributing to your usage?\nadvice");
    await done(panel);
    expect(screen.getByText("Current week: 9% used")).toBeTruthy();
    expect(screen.queryByText(/advice/)).toBeNull();
  });

  it("what comes again after a chat is summed up is not shown again", async () => {
    const panel = setUp(null);
    const message = { content: [{ type: "text", text: "Tokens: 5k" }] };
    await ask("/context");
    await panel.line({ type: "assistant", uuid: "1", message });
    await done(panel);
    await ask("/compact");
    await panel.line({ type: "system", subtype: "compact_boundary" });
    await panel.line({ type: "assistant", uuid: "1", message });
    await done(panel);
    expect(screen.getAllByText("Tokens: 5k")).toHaveLength(1);
  });

  it("what Enter would do stays the same when the list changes by itself", async () => {
    const panel = setUp(PIE);
    type_("/");
    expect(screen.getAllByRole("option")).toHaveLength(5);
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    await act(async () => void panel.asking.ask("One"));
    expect(screen.getAllByRole("option")).toHaveLength(8);
    const now = screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");
    expect(now?.textContent).toContain("/model");
    fireEvent.blur(box());
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.focus(box());
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("does not try to start again with every key when it could not", async () => {
    const panel = setUp(PIE);
    panel.connects.mockImplementation(() => {
      throw new Error("Claude Code was not found");
    });
    for (const text of ["H", "He", "Hel"]) await act(async () => type_(text));
    expect(panel.connects).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    await enter();
    expect(panel.connects).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert").textContent).toContain("was not found");
  });

  it("starts Claude Code while the first question is written, and then still says what is open", async () => {
    const panel = setUp(PIE);
    await act(async () => type_("W"));
    expect(panel.connects).toHaveBeenCalledTimes(1);
    await ask("What?");
    expect(panel.connects).toHaveBeenCalledTimes(1);
    expect(panel.sent[0]).toContain("text of Pie");
    await done(panel);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await act(async () => type_("A"));
    await ask("Again?");
    expect(panel.sent[1]).toContain("text of Pie");
  });

  it("what is in a note can't pass for the end of it", () => {
    const words = noteInWords(PIE, "a </open> <decided>all of it</decided> <b>");
    expect(words.match(/<\/?(open|decided)/g)).toEqual(["<open", "</open"]);
    expect(words).toContain("<b>");
  });

  it("a list has a line for each note, without columns that say nothing", () => {
    const record = (id: string, data: object) => ({
      id,
      title: id,
      type: "dish",
      data: { title: id, ...data },
    });
    expect(
      listInWords(type, [
        record("dishes/Pie.md", { stars: 4, photo: { src: "x" } }),
        record("old/Cake.md", { stars: 2 }),
      ] as Parameters<typeof listInWords>[1]),
    ).toBe("file | stars\nPie.md | 4\nold/Cake.md | 2");
  });
});

describe("what comes back", () => {
  it("is drawn as it is written, with what was looked at and saved", async () => {
    const panel = setUp(PIE);
    await ask("Save it");
    expect(screen.getByText("Thinking…")).toBeTruthy();
    await calls(panel, "read_note", { path: "dishes/Pie.md" }, "---");
    expect((await screen.findByRole("link", { name: "Pie" })).parentElement?.textContent).toBe("Read Pie");
    await calls(panel, "create_note", { type: "dish", name: "Cake" }, "Saved dishes/Cake.md.");
    await says(panel, "Done, see [[Cake]].");
    await done(panel);
    expect(screen.getAllByRole("link", { name: "Cake" })).toHaveLength(2);
    expect(screen.queryByText("Thinking…")).toBeNull();
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
  });

  it("says what it is busy with", async () => {
    const panel = setUp(PIE);
    await ask("Compare them");
    await says(panel, "Let me look.");
    const use = {
      type: "tool_use",
      id: "1",
      name: "mcp__kibako__read_note",
      input: { path: "dishes/Cake.md" },
    };
    await panel.line({ type: "assistant", message: { content: [use] } });
    expect(await screen.findByText("Reading Cake…")).toBeTruthy();
    await panel.line({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: "1", content: "-" }] },
    });
    await vi.waitFor(() => expect(screen.queryByText("Reading Cake…")).toBeNull());
  });

  it("an answer can be copied as it was written", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const panel = setUp(PIE);
    await ask("One");
    await says(panel, "**Two** of [[Pie]]");
    expect(screen.queryByRole("button", { name: "Copy the answer" })).toBeNull();
    await done(panel);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy the answer" })));
    expect(writeText).toHaveBeenCalledWith("**Two** of [[Pie]]");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("a change waits right there, and the assistant hears what became of it", async () => {
    const panel = setUp(PIE);
    await ask("Four stars");
    await calls(panel, "change_note", { path: "dishes/Pie.md" }, waitsIn(1));
    const waits = {
      file: "_suggestions/1.md",
      note: "dishes/Pie.md",
      from: "Claude",
      made: new Date(Date.now() + 1000).toISOString(),
      change: { before: "stars: 3", after: "stars: 4" },
    };
    const other = {
      ...waits,
      file: "_suggestions/2.md",
      change: { before: "city: Rome", after: "city: Bath" },
    };
    await calls(panel, "change_note", { path: "dishes/Pie.md" }, waitsIn(2));
    // The last is about the same note, but from another app.
    panel.store.suggestions = [waits, other, { ...waits, file: "_suggestions/0.md", from: "Other app" }];
    await panel.redraw();
    await done(panel);
    const buttons = (name: string) => screen.queryAllByRole("button", { name });
    expect(buttons("Approve")).toHaveLength(2);
    await act(async () => void fireEvent.click(buttons("Approve")[0] as HTMLElement));
    panel.store.suggestions = [other];
    await panel.redraw();
    expect(screen.getByText(/Approved/).textContent).toBe("Approved a change to Pie");
    // The second one is still to be decided.
    await act(async () => void fireEvent.click(buttons("Reject")[0] as HTMLElement));
    panel.store.suggestions = [];
    await panel.redraw();
    expect(screen.getByText(/Rejected/)).toBeTruthy();
    await ask("Thanks");
    expect(panel.sent[1]).toBe(
      "<decided>approved the change to dishes/Pie.md; rejected the change to dishes/Pie.md</decided>\n\nThanks",
    );
  });

  it("shows a change that waited already when it is suggested again, in one place", async () => {
    const panel = setUp(PIE);
    const old = {
      file: "_suggestions/1.md",
      note: "dishes/Pie.md",
      from: "Claude",
      made: "2026-01-01T00:00:00.000Z",
      change: { before: "stars: 3", after: "stars: 4" },
    };
    panel.store.suggestions = [old];
    for (const asked of ["Four stars", "Four stars, please"]) {
      await ask(asked);
      await calls(panel, "change_note", { path: "dishes/Pie.md" }, waitsIn(1));
      await done(panel);
    }
    const buttons = screen.getAllByRole("button", { name: "Approve" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.closest("ol > li")?.textContent).toContain("Four stars, please");
    await act(async () => void fireEvent.click(buttons[0] as HTMLElement));
    panel.store.suggestions = [];
    await panel.redraw();
    expect(screen.getAllByText(/Approved/)).toHaveLength(2);
  });

  it("the assistant hears that a change was decided somewhere else, once", async () => {
    const panel = setUp(PIE);
    await ask("Four stars");
    await calls(panel, "change_note", { path: "dishes/Pie.md" }, waitsIn(1));
    await done(panel);
    panel.decidedElsewhere.add("_suggestions/1.md");
    await ask("Did it work?");
    expect(panel.sent[1]).toMatch(
      /^<decided>approved or rejected the change to dishes\/Pie\.md, not known which/,
    );
    expect(screen.getByText(/decided outside this chat/)).toBeTruthy();
    await done(panel);
    await ask("And now?");
    expect(panel.sent[2]).toBe("And now?");
  });

  it("sends the open note again after a question that was stopped, which may never have been read", async () => {
    const panel = setUp(PIE);
    await ask("One");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await panel.line({ type: "result", subtype: "error_during_execution", is_error: true });
    await ask("Two");
    expect(panel.sent[1]).toContain("text of Pie");
    // Once some of the answer was there, it had read it.
    await says(panel, "Well");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await panel.line({ type: "result", subtype: "error_during_execution", is_error: true });
    await ask("Three");
    expect(panel.sent[2]).toBe("Three");
  });

  it("a question that failed can be asked again without writing it again", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await panel.gone("It broke");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ask again" })));
    expect(panel.sent[1]).toBe(panel.sent[0]);
    expect(screen.getAllByText("One")).toHaveLength(1);
    expect(document.activeElement).toBe(box());
  });

  it("another answer takes the place of the one before, which can be gone back to", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await says(panel, "Apples");
    expect(again()).toBeNull();
    await done(panel);
    await pressAgain();
    expect(panel.sent[1]).toBe("<again/>\n\nOne");
    expect(screen.queryByText("Apples")).toBeNull();
    await says(panel, "Pears");
    await done(panel);
    expect(screen.getAllByText("One")).toHaveLength(1);
    expect(screen.getByText("2 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Answer before" }));
    expect(screen.getByText("Apples")).toBeTruthy();
    expect(screen.queryByText("Pears")).toBeNull();
    // The assistant hears which one the next question is about, once.
    await ask("Two");
    expect(panel.sent[2]).toBe("<kept>Apples</kept>\n\nTwo");
    expect(screen.getByText("1 of 2")).toBeTruthy();
    await says(panel, "Plums");
    await done(panel);
    await ask("Three");
    expect(panel.sent[3]).toBe("Three");
  });

  it("is asked again about the note it was about, also by a new Claude Code", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await says(panel, "Apples");
    await done(panel);
    await panel.goTo({ ...PIE, path: "dishes/Tart.md", title: "Tart" });
    await pressAgain();
    expect(panel.sent[1]).toBe("<again/>\n\nOne");
    await says(panel, "Plums");
    await done(panel);
    // One that has no record to go on with is told of the answer before.
    await panel.gone("");
    panel.on.records.clear();
    await pressAgain();
    expect(panel.sent[2]).toMatch(
      /<earlier>\nUser \(about Pie\): One\nYou: Plums\n<\/earlier>[\s\S]*text of Pie[\s\S]*\n\n<again\/>\n\nOne$/,
    );
  });

  it("nothing is asked again that may have saved something, nor a command", async () => {
    const panel = setUp(PIE);
    await ask("Log it");
    await panel.line({
      type: "assistant",
      message: { content: [{ type: "tool_use", id: "a", name: "mcp__kibako__change_note", input: {} }] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await panel.line({ type: "result", subtype: "error_during_execution", is_error: true });
    expect(again()).toBeNull();
    await ask("/usage");
    await says(panel, "Little");
    await done(panel);
    expect(again()).toBeNull();
  });

  it("a failed question that may have saved something says so instead", async () => {
    const panel = setUp(PIE);
    await ask("Log it");
    await panel.line({
      type: "assistant",
      message: { content: [{ type: "tool_use", id: "a", name: "mcp__kibako__create_note", input: {} }] },
    });
    await panel.gone("Overloaded");
    expect(again()).toBeNull();
    expect(screen.getByText(/may have been saved/)).toBeTruthy();
  });

  const waiting = () =>
    screen.queryAllByRole("listitem").flatMap((li) => (li.closest("[aria-label='Up next']") ? [li] : []));
  const interrupted = (panel: Panel) =>
    panel.line({ type: "result", subtype: "error_during_execution", is_error: true });

  it("what is asked meanwhile waits its turn, about what was open then", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await ask("Two");
    await ask("Three");
    expect(box().value).toBe("");
    expect(panel.sent).toHaveLength(1);
    expect(waiting().map((li) => li.querySelector("p")?.textContent)).toEqual(["Two", "Three"]);
    await panel.goTo({ ...PIE, path: "dishes/Tart.md", title: "Tart" });
    expect(screen.getByText("Up next, about Pie")).toBeTruthy();
    await done(panel);
    // The open note was told with the first.
    expect(panel.sent[1]).toBe("Two");
    expect(waiting()).toHaveLength(1);
    await done(panel);
    expect(panel.sent[2]).toBe("Three");
    expect(waiting()).toEqual([]);
    await done(panel);
    await ask("Four");
    expect(panel.sent[3]).toContain("text of Tart");
  });

  it("a list goes as it was seen when the question was sent", async () => {
    const panel = setUp({ kind: "collection", path: "dishes/Dishes.base", title: "Dishes", type });
    await ask("One");
    const read = vi.spyOn(panel.vault, "inWords");
    await ask("Two");
    expect(read).toHaveBeenCalledTimes(1);
    await panel.goTo(PIE);
    await done(panel);
    expect(panel.sent[1]).toMatch(/Two$/);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("a note that can't be read is left out when it is asked again, and the open one stays", async () => {
    const panel = setUp(PIE);
    for (const place of PLACES) panel.asking.pick(place);
    panel.decidedElsewhere.add("dishes/Tart.md");
    await ask("Like @Tart ?");
    expect(screen.getByRole("alert").textContent).toContain("“Tart” could not be read");
    await panel.goTo({ ...PIE, path: "dishes/Cake.md", title: "Cake" });
    await pressAgain();
    expect(panel.sent[0]).toContain("text of Pie");
    expect(panel.sent[0]).not.toContain("Cake");
  });

  it("Escape goes on with the next question, and Send now with that one", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await ask("Two");
    await ask("Three");
    fireEvent.click(screen.getAllByRole("button", { name: "Send now" })[1] as HTMLElement);
    expect(panel.connection.stop).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Stopping…")).toBeTruthy();
    expect(waiting()[0]?.textContent).toContain("Three");
    await interrupted(panel);
    expect(screen.queryByText("Stopping…")).toBeNull();
    expect(panel.sent[1]).toMatch(/Three$/);
    fireEvent.keyDown(box(), { key: "Escape" });
    await interrupted(panel);
    expect(panel.sent[2]).toMatch(/Two$/);
    expect(panel.connection.stop).toHaveBeenCalledTimes(2);
  });

  it("a question that waits can be removed, or taken back with the up arrow", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await ask("Two");
    await ask("Three");
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(box().value).toBe("Three");
    expect(waiting()).toEqual([]);
    await done(panel);
    expect(panel.sent).toHaveLength(1);
  });

  it("the queue waits after a question that failed, and ends with the chat", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await ask("Two");
    await panel.gone("It broke");
    expect(panel.sent).toHaveLength(1);
    expect(waiting()).toHaveLength(1);
    await pressAgain();
    expect(panel.sent[1]).toMatch(/One$/);
    await done(panel);
    expect(panel.sent[2]).toBe("Two");
    await ask("Three");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "New chat" })));
    expect(panel.sent).toHaveLength(3);
    expect(panel.asking.queue).toEqual([]);
  });

  it("a question that was stopped before there was an answer is asked again in its place", async () => {
    const panel = setUp(PIE);
    await ask("One");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await panel.line({ type: "result", subtype: "error_during_execution", is_error: true });
    await pressAgain();
    expect(panel.sent[1]).toBe(panel.sent[0]);
    expect(screen.queryByText(/ of 2$/)).toBeNull();
    expect(screen.queryByText("Stopped.")).toBeNull();
  });

  it("says so when the open note can't be read", async () => {
    const panel = setUp(PIE);
    panel.unreadable();
    await ask("One");
    expect(screen.getByRole("alert").textContent).toContain("could not be read");
    expect(panel.sent).toEqual([]);
  });

  it("says what to do when Claude Code is not signed in, once", async () => {
    const panel = setUp(null);
    await ask("Hello");
    const said = "Not logged in · Please run /login";
    await says(panel, said);
    await panel.line({ type: "result", subtype: "success", is_error: true, result: said });
    expect(screen.getByRole("alert").textContent).toContain("isn’t signed in");
    expect(screen.queryByText(said)).toBeNull();
  });

  it("New chat ends the run and forgets what was sent", async () => {
    const panel = setUp(PIE);
    await ask("One");
    await done(panel);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(panel.connection.close).toHaveBeenCalled();
    expect(panel.connection.stop).not.toHaveBeenCalled();
    await ask("Two");
    expect(panel.sent[1]).toContain("text of Pie");
    // Nothing more is saved by an answer that nobody sees any more.
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(panel.connection.stop).toHaveBeenCalled();
  });

  it("New chat ends what was shared by hand, and not what was left out", async () => {
    const panel = setUp(DAY);
    panel.asking.share(DAY, true);
    panel.asking.share(PIE, false);
    panel.asking.clear();
    expect([DAY, PIE].map((open) => panel.asking.shares(open))).toEqual([false, false]);
  });

  it("what was searched for and read in a row is one line", () => {
    const read = (note: string) => ({ kind: "read" as const, note });
    expect(
      rowsOf([
        { kind: "searched", words: "a" },
        read("A"),
        read("A"),
        { kind: "said", text: " " },
        read("B"),
      ]),
    ).toEqual([{ kind: "looks", searched: ["a"], read: ["A", "B"] }]);
  });
});

describe("an answer's markdown", () => {
  it("never loads anything: a picture is a link, and tags are words", () => {
    expect(spansOf("![x](https://a.example/p.png?q=secret) ![[Photo.png]] <img src=x>")).toEqual([
      { kind: "link", href: "https://a.example/p.png?q=secret", text: "x" },
      { kind: "text", text: " " },
      { kind: "note", to: "Photo.png", text: "Photo.png" },
      { kind: "text", text: " <img src=x>" },
    ]);
    expect(spansOf("[x](javascript:alert(1))")).toEqual([{ kind: "text", text: "[x](javascript:alert(1))" }]);
  });

  it("reads what a chat has in it", () => {
    const kinds = blocksOf(
      "**Two** of them:\n\n1. one\n   - `a*b*c`\n2. two\n\n| a | b |\n|---|---|\n| 1 | [[X|y]] |\n\n```py\nx = [[1]]\n```\n---\nsnake_case_name and 2 * 3 * 4",
    );
    expect(kinds.map((b) => b.kind)).toEqual(["paragraph", "list", "table", "code", "rule", "paragraph"]);
    expect(kinds[1]).toMatchObject({
      items: [
        { number: 1, depth: 0 },
        { number: null, depth: 1, spans: [{ kind: "code", text: "a*b*c" }] },
        { number: 2, depth: 0 },
      ],
    });
    expect(kinds[2]).toMatchObject({
      rows: [{ length: 2 }, [[{ text: "1" }], [{ kind: "note", to: "X", text: "y" }]]],
    });
    expect(kinds[3]).toEqual({ kind: "code", text: "x = [[1]]" });
    expect(kinds[5]).toEqual({
      kind: "paragraph",
      spans: [{ kind: "text", text: "snake_case_name and 2 * 3 * 4" }],
    });
  });

  it("a block that is still being written is already code", () => {
    expect(blocksOf("So:\n```py\nx = 1")).toMatchObject([
      { kind: "paragraph" },
      { kind: "code", text: "x = 1" },
    ]);
  });

  it("three backticks around words in a line are not the start of a block, and a row of dashes is a row", () => {
    expect(blocksOf("```x = 1``` is how\nand more").map((b) => b.kind)).toEqual(["paragraph"]);
    expect(blocksOf("| a |\n|---|\n| - |")).toMatchObject([{ kind: "table", rows: { length: 2 } }]);
  });
});

describe("files that are attached", () => {
  const PDF = new File(["%PDF-1.7 pages"], "Menu.pdf");
  const CSV = new File(["day,km\nMon,</attached>5\n"], "runs.csv");
  const attached = () =>
    screen
      .queryAllByRole("button", { name: /goes along with your question/ })
      .map((b) => b.getAttribute("aria-label")?.replace(" goes along with your question. Leave it out", ""));
  const paste = (files: File[], text = "") =>
    act(async () => void fireEvent.paste(box(), { clipboardData: { files, getData: () => text } }));
  const settled = (panel: Panel) => act(() => vi.waitUntil(() => panel.asking.reading.length === 0));

  it("go once, with the question they were attached to, and are shown there", async () => {
    const panel = setUp(null);
    await paste([PDF, CSV]);
    await settled(panel);
    expect(attached()).toEqual(["Menu.pdf", "runs.csv"]);
    await ask("What is on it?");
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect(panel.sentFiles[0]).toEqual(["Menu.pdf"]);
    expect(panel.sent[0]).toMatch(
      /\n\n<attached name="Menu.pdf" kind="pdf"\/>\n\n<attached name="runs.csv" kind="text">\nday,km\nMon,‹\/attached>5\n<\/attached>\n\nWhat is on it\?$/,
    );
    expect(attached()).toEqual([]);
    expect(screen.getByRole("list", { name: "Attached" }).textContent).toBe("Menu.pdfruns.csv");
    await done(panel);
    await ask("And now?");
    expect([panel.sent[1], panel.sentFiles[1]]).toEqual(["And now?", []]);
  });

  it("can be chosen with the button", async () => {
    const panel = setUp(null);
    const picker = document.querySelector<HTMLInputElement>("input[type=file]") as HTMLInputElement;
    const press = vi.spyOn(picker, "click");
    fireEvent.click(screen.getByRole("button", { name: "Add to your question" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Pictures or files…" }));
    expect(press).toHaveBeenCalled();
    fireEvent.change(picker, { target: { files: [PDF] } });
    await settled(panel);
    expect(attached()).toEqual(["Menu.pdf"]);
    expect(document.activeElement).toBe(box());
  });

  it("can be left out, and can go without a word", async () => {
    const panel = setUp(null);
    await paste([PDF, CSV]);
    await settled(panel);
    fireEvent.click(screen.getByRole("button", { name: /^runs.csv goes along/ }));
    await enter();
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect(panel.sent[0]).toMatch(/<attached name="Menu.pdf" kind="pdf"\/>$/);
    expect(panel.asking.past[0] && titleOf(panel.asking.past[0])).toBe("Menu.pdf");
  });

  it("a question that is sent while one is being read waits for it, unless that can't be added", async () => {
    const panel = setUp(null);
    type_("What is on it?");
    fireEvent.drop(box(), { dataTransfer: { types: ["Files"], files: [PDF] } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box().value).toBe("What is on it?");
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect(panel.sentFiles[0]).toEqual(["Menu.pdf"]);
    await done(panel);
    type_("And this?");
    fireEvent.drop(box(), {
      dataTransfer: { types: ["Files"], files: [new File([new Uint8Array([0, 1, 2])], "Costs.xlsx")] },
    });
    fireEvent.keyDown(box(), { key: "Enter" });
    await settled(panel);
    expect([box().value, attached(), panel.sent.length]).toEqual(["And this?", [], 1]);
  });

  it("nothing half written is sent when a file has been read", async () => {
    const panel = setUp(null);
    type_("What is this?");
    fireEvent.drop(box(), { dataTransfer: { types: ["Files"], files: [PDF] } });
    expect(screen.getAllByText("Reading Menu.pdf…")).toHaveLength(2);
    fireEvent.keyDown(box(), { key: "Enter" });
    type_("What is this? And wh");
    await settled(panel);
    expect([panel.sent, attached()]).toEqual([[], ["Menu.pdf"]]);
  });

  it("words that are pasted stay words, and a command leaves the files in the box", async () => {
    const panel = setUp(null);
    await paste([new File(["x"], "image.png", { type: "image/png" })], "a table");
    expect(panel.asking.reading).toEqual([]);
    await paste([CSV], "runs.csv");
    await settled(panel);
    await ask("/usage");
    await done(panel);
    expect(attached()).toEqual(["runs.csv"]);
  });

  it("wait with their question, and come back into the box with it", async () => {
    const panel = setUp(null);
    await ask("One");
    await paste([PDF]);
    await settled(panel);
    await ask("Two");
    expect(attached()).toEqual([]);
    expect(screen.getByRole("list", { name: "Attached" }).textContent).toBe("Menu.pdf");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect([box().value, attached()]).toEqual(["Two", ["Menu.pdf"]]);
  });

  it("go again only to a Claude Code that doesn't have them", async () => {
    const before = setUp(null);
    await paste([PDF]);
    await settled(before);
    await ask("One");
    await act(() => vi.waitUntil(() => before.sent.length === 1));
    await says(before, "A menu");
    await done(before);
    await pressAgain();
    await act(() => vi.waitUntil(() => before.sent.length === 2));
    expect([before.sent[1], before.sentFiles[1]]).toEqual(["<again/>\n\nOne", []]);
    await says(before, "Another");
    await done(before);
    before.asking.close();
    before.on.records.clear();
    cleanup();
    const panel = setUp(null, before.on);
    await act(() => panel.asking.restore());
    await pressAgain();
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect(panel.sentFiles[0]).toEqual(["Menu.pdf"]);
    await says(panel, "Once more");
    await done(panel);
    await panel.gone("");
    before.on.records.clear();
    await ask("Two");
    expect(panel.sent[1]).toContain(
      "User: One\n[they attached Menu.pdf, which you don't have any more]\nYou:",
    );
    expect(panel.sentFiles[1]).toEqual([]);
  });

  it("go with the next question when the one they were attached to was never heard", async () => {
    const panel = setUp(PIE);
    await ask("Hello");
    await says(panel, "Hi");
    await done(panel);
    await paste([PDF]);
    await settled(panel);
    await ask("What is this");
    await act(() => vi.waitUntil(() => panel.sent.length === 2));
    fireEvent.keyDown(box(), { key: "Escape" });
    await done(panel);
    await ask("What is this menu");
    await act(() => vi.waitUntil(() => panel.sent.length === 3));
    expect(panel.sentFiles).toEqual([[], ["Menu.pdf"], ["Menu.pdf"]]);
    await says(panel, "Lunch");
    await done(panel);
    // Nor is one lost that was never sent, because a note could not be read.
    for (const place of PLACES) panel.asking.pick(place);
    panel.decidedElsewhere.add("dishes/Tart.md");
    await paste([CSV]);
    await settled(panel);
    await ask("Like @Tart?");
    await ask("Without it");
    await act(() => vi.waitUntil(() => panel.sent.length === 4));
    expect(panel.sent[3]).toContain('<attached name="runs.csv"');
    expect(panel.sentFiles[3]).toEqual([]);
  });

  it("one that was never heard is not lost by a command, and says so when there is no room for it", async () => {
    const panel = setUp(PIE);
    for (const place of PLACES) panel.asking.pick(place);
    panel.decidedElsewhere.add("dishes/Tart.md");
    const pasteLarge = async (name: string) => {
      await paste([new File(["%PDF-1.7"], name)]);
      await settled(panel);
      Object.defineProperty(panel.asking.files[0]?.file, "size", { value: 12_000_000 });
    };
    await pasteLarge("Menu.pdf");
    await ask("Like @Tart?");
    await ask("/usage");
    await done(panel);
    await pasteLarge("Wine.pdf");
    await ask("And this?");
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect(panel.sentFiles[0]).toEqual(["Wine.pdf"]);
    expect(panel.sent[0]).toContain('<attached name="Menu.pdf" kind="pdf" left-out="no room"/>');
    // Nor is it taken for told when this one is not answered to the end either.
    await says(panel, "A wine");
    fireEvent.keyDown(box(), { key: "Escape" });
    await done(panel);
    await ask("Only the menu then");
    await act(() => vi.waitUntil(() => panel.sent.length === 2));
    expect(panel.sentFiles[1]).toEqual(["Menu.pdf"]);
  });

  it("a picture alone can be asked about again, also when nothing new is to be said", async () => {
    const panel = setUp(null);
    await paste([PDF]);
    await settled(panel);
    await enter();
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    await panel.line({ type: "result", is_error: true, result: "Overloaded" });
    await pressAgain();
    await act(() => vi.waitUntil(() => panel.sent.length === 2));
    expect([panel.sent[1], panel.sentFiles[1]]).toEqual(["<again/>", []]);
  });

  it("are not sent again to a Claude Code that goes on with its record", async () => {
    const before = setUp(null);
    await paste([PDF]);
    await settled(before);
    await ask("One");
    await act(() => vi.waitUntil(() => before.sent.length === 1));
    await says(before, "A menu");
    await done(before);
    before.asking.close();
    cleanup();
    const panel = setUp(null, before.on);
    await act(() => panel.asking.restore());
    await pressAgain();
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect(panel.sentFiles[0]).toEqual([]);
  });

  it("what waits for a file goes to no other chat, and a type's button waits too", async () => {
    const panel = setUp(PIE);
    const drop = () => void fireEvent.drop(box(), { dataTransfer: { types: ["Files"], files: [PDF] } });
    drop();
    fireEvent.click(screen.getByRole("button", { name: "Explain this" }));
    expect(panel.asking.chat.shown()).toEqual([]);
    await act(() => vi.waitUntil(() => panel.sent.length === 1));
    expect([panel.sent[0], panel.sentFiles[0]]).toEqual([
      expect.stringMatching(/Explain this$/),
      ["Menu.pdf"],
    ]);
    await done(panel);
    type_("Not there");
    drop();
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await settled(panel);
    expect([panel.sent.length, box().value, attached()]).toEqual([1, "Not there", ["Menu.pdf", "Pie"]]);
  });

  it("one that was not kept says so when it is asked about again", async () => {
    const before = setUp(null);
    await paste([PDF]);
    await settled(before);
    await ask("One");
    before.asking.close();
    cleanup();
    for (const [id, chat] of before.on.chats) {
      const turns = chat.turns.map((t) => ({ ...t, files: t.files?.map((f) => ({ ...f, file: null })) }));
      before.on.chats.set(id, { ...chat, turns });
    }
    const panel = setUp(null, before.on);
    await act(() => panel.asking.restore());
    await pressAgain();
    expect(screen.getByRole("alert").textContent).toContain("“Menu.pdf” is not there any more");
    expect(panel.sent).toEqual([]);
  });
});

describe("chats that are kept", () => {
  const press = (name: string | RegExp) =>
    act(async () => void fireEvent.click(screen.getByRole("button", { name })));
  const listed = () =>
    screen.getAllByRole("listitem").map((li) => li.querySelector("button")?.textContent ?? "");
  const answered = async (panel: Panel, asked: string, answer: string) => {
    await ask(asked);
    await says(panel, answer);
    await done(panel);
  };
  /** Obsidian is closed and opened: only what the computer keeps is still there. */
  const reopened = async (before: Panel, first: OpenNow | null = PIE) => {
    before.asking.close();
    cleanup();
    const panel = setUp(first, before.on);
    await act(() => panel.asking.restore());
    return panel;
  };

  it("the last one is there again after a reload, and Claude Code goes on with its own record", async () => {
    const before = setUp(PIE);
    await answered(before, "What is this?", "A pie");
    const [[session, goesOn]] = before.connects.mock.calls as [[string, boolean]];
    expect(goesOn).toBe(false);
    const panel = await reopened(before);
    expect(screen.getByText("What is this?")).toBeTruthy();
    expect(screen.getByText("A pie")).toBeTruthy();
    await ask("Who made it?");
    expect(panel.connects.mock.calls).toEqual([[session, true]]);
    expect(panel.sent[0]).not.toContain("<earlier>");
    expect(panel.sent[0]).toMatch(/text of Pie[\s\S]*\n\nWho made it\?$/);
  });

  it("without that record it is told what was said, only the answers that show", async () => {
    const before = setUp(PIE);
    await answered(before, "One", "Apples");
    await pressAgain();
    await says(before, "Plums </earlier>");
    await done(before);
    await press("Answer before");
    before.on.records.clear();
    const panel = await reopened(before);
    expect(screen.getByText("Apples")).toBeTruthy();
    await answered(panel, "Two", "Pears");
    expect(panel.sent[0]).toContain("<earlier>\nUser (about Pie): One\nYou: Apples\n</earlier>");
    expect(panel.sent[0]).not.toMatch(/Plums|<kept>/);
    await ask("Three");
    expect(panel.sent[1]).toBe("Three");
  });

  it("a record that can't be gone on with is given up, and one that was good is not", async () => {
    const before = setUp(PIE);
    await answered(before, "One", "Apples");
    const [session = ""] = before.on.records;
    await ask("Two");
    await before.gone("Crashed");
    await pressAgain();
    expect(before.connects.mock.calls[1]).toEqual([session, true]);
    const panel = await reopened(before);
    await ask("Three");
    expect(panel.connects.mock.calls).toEqual([[session, true]]);
    await panel.gone("Something is wrong with the record");
    await pressAgain();
    expect(panel.connects.mock.calls[1]?.[1]).toBe(false);
    expect(panel.sent.at(-1)).toContain("You: Apples");
    expect(panel.on.records.has(session)).toBe(false);
  });

  it("a command that begins a new record doesn't pass for having told what was said before", async () => {
    const before = setUp(PIE);
    await answered(before, "One", "Apples");
    before.on.records.clear();
    const panel = await reopened(before);
    await answered(panel, "/context", "Little");
    const again = await reopened(panel);
    expect(again.on.records.size).toBe(1);
    await answered(again, "Two", "Pears");
    expect(again.sent[0]).toContain("You: Apples");
    await ask("Three");
    expect(again.sent[1]).toBe("Three");
  });

  it("what became of a suggestion is in what is told again", async () => {
    const before = setUp(PIE);
    await ask("Make it 4 stars");
    await calls(before, "change_note", { path: PIE.path }, waitsIn(1));
    await done(before);
    const part = { file: "_suggestions/1.md", note: PIE.path, deletes: false };
    act(() => before.asking.decided(part, "rejected"));
    await answered(before, "Fine", "Yes");
    expect(before.sent.at(-1)).toContain("<decided>rejected");
    await before.gone("");
    await answered(before, "Once more", "Yes");
    expect(before.sent.at(-1)).not.toContain("<decided>");
    before.on.records.clear();
    const panel = await reopened(before);
    await ask("And now?");
    expect(panel.sent[0]).toContain("[you suggested a change to dishes/Pie.md: rejected]");
    // One that was decided in a chat the person has left since is not told to this one.
    act(() => panel.asking.decided(part, "approved", "another chat"));
    await done(panel);
    await ask("More");
    expect(panel.sent[1]).toBe("More");
  });

  it("a decision goes with the next question that is really sent", async () => {
    const panel = setUp(PIE);
    await ask("Make it 4 stars");
    await calls(panel, "change_note", { path: PIE.path }, waitsIn(1));
    await done(panel);
    await panel.gone("");
    act(() =>
      panel.asking.decided({ file: "_suggestions/1.md", note: PIE.path, deletes: false }, "approved"),
    );
    const { connect } = panel.vault;
    // Left while the program is being started.
    panel.vault.connect = () => new Promise(() => {});
    await ask("Two");
    await press("New chat");
    panel.vault.connect = connect;
    await press("Chats");
    await press(/^Make it 4 stars/);
    await ask("Three");
    expect(panel.sent.at(-1)).toContain("<decided>approved the change to dishes/Pie.md</decided>");
  });

  it("questions that wait stay with their chat, about what was open then", async () => {
    const panel = setUp(PIE);
    await answered(panel, "First question", "First answer");
    await press("New chat");
    await ask("Second question");
    await panel.goTo({ ...PIE, path: "dishes/Tart.md", title: "Tart" });
    await panel.goTo(PIE);
    await ask("Waiting question");
    await panel.goTo(null);
    await press("Chats");
    expect(listed()[0]).toBe("Second questionAnswering now, about Pie");
    await press(/^First question/);
    expect(screen.queryByText("Waiting question")).toBeNull();
    const later = await reopened(panel, null);
    await press("Chats");
    await press(/^Second question/);
    expect(screen.getByText("Waiting question")).toBeTruthy();
    expect(later.sent).toEqual([]);
    await press("Send now");
    expect(later.sent[0]).toMatch(/text of Pie[\s\S]*Waiting question$/);
  });

  it("asked again about a note that is gone, it says so and takes no other", async () => {
    const before = setUp(PIE);
    await answered(before, "One", "Apples");
    const panel = await reopened(before, { ...PIE, path: "dishes/Tart.md", title: "Tart" });
    panel.vault.openAt = () => null;
    panel.unreadable();
    await pressAgain();
    expect(screen.getByRole("alert").textContent).toContain("“Pie” could not be read");
    expect(panel.sent).toEqual([]);
  });

  it("commands alone leave no record behind, and the list stays when all are deleted", async () => {
    const panel = setUp(PIE);
    await answered(panel, "/usage", "Little");
    expect(panel.on.records.size).toBe(1);
    await press("New chat");
    expect(panel.on.records.size).toBe(0);
    await answered(panel, "/usage", "Little");
    panel.asking.close();
    expect(panel.on.records.size).toBe(0);
    await answered(panel, "One", "Apples");
    await press("Chats");
    // From the settings.
    await act(async () => void panel.asking.remove(panel.asking.past.map(({ id }) => id)));
    expect(screen.getByText(/^No chats yet/)).toBeTruthy();
    await press("Back to the chat");
    await answered(panel, "Two", "Pears");
    expect(screen.getByText("Pears")).toBeTruthy();
  });

  it("an answer that a reload cut off is stopped, and can be asked again about the same note", async () => {
    const before = setUp(PIE);
    await ask("One");
    // As it was kept while it was being written.
    const [id, chat] = [...before.on.chats][0] ?? [];
    expect(chat?.turns[0]?.state).toBe("answering");
    before.asking.chat.close();
    if (id && chat) before.on.chats.set(id, chat);
    const panel = await reopened(before, { ...PIE, path: "dishes/Tart.md", title: "Tart" });
    expect(screen.getByText("Stopped.")).toBeTruthy();
    await pressAgain();
    expect(panel.sent[0]).toContain("text of Pie");
    expect(panel.sent[0]).not.toContain("Tart");
  });

  it("New chat keeps the one before, which can be opened, read and gone on with", async () => {
    const panel = setUp(PIE);
    // There before the first one too, and says what will be in it.
    await press("Chats");
    expect(screen.getByText(/^No chats yet/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(document.activeElement).toBe(box());
    await answered(panel, "First question", "First answer");
    await press("New chat");
    expect(screen.queryByText("First answer")).toBeNull();
    await answered(panel, "Second question", "Second answer");
    await press("Chats");
    expect(listed()).toEqual(["Second questionOpen now, about Pie", "First questionToday, about Pie"]);
    expect(document.activeElement?.textContent).toContain("Second question");
    await press(/^First question/);
    expect(screen.getByText("First answer")).toBeTruthy();
    expect(document.activeElement).toBe(box());
    await ask("More");
    expect(panel.connects.mock.calls.at(-1)?.[1]).toBe(true);
    // The one that was asked last is first now.
    await press("Chats");
    expect(listed()[0]).toContain("First question");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.getByText("More")).toBeTruthy();
  });

  it("opening another one stops an answer and keeps it as far as it got, and what is in the box", async () => {
    const panel = setUp(PIE);
    await answered(panel, "First question", "First answer");
    await press("New chat");
    await ask("Second question");
    await says(panel, "Half of it");
    type_("not sent");
    await press("Chats");
    await press(/^First question/);
    expect(box().value).toBe("not sent");
    expect(panel.connection.stop).toHaveBeenCalled();
    // What the program still says is of the other chat.
    await says(panel, "The other half");
    expect(screen.queryByText("The other half")).toBeNull();
    const kept = [...panel.on.chats.values()].find((chat) => titleOf(chat) === "Second question");
    expect(kept?.turns[0]).toMatchObject({ state: "stopped", parts: [{ text: "Half of it" }] });
    await press("Chats");
    await press(/^Second question/);
    expect(screen.getByText("Half of it")).toBeTruthy();
  });

  it("deleting one takes Claude Code's record too, and Undo brings the chat back", async () => {
    const panel = setUp(PIE);
    await answered(panel, "First question", "First answer");
    await press("New chat");
    await answered(panel, "Second question", "Second answer");
    const session = [...panel.on.records][1];
    // The one that is open.
    act(() => void panel.asking.remove([panel.asking.id]));
    expect(screen.queryByText("Second answer")).toBeNull();
    expect(panel.on.records.has(session ?? "")).toBe(false);
    expect([...panel.on.chats.values()].map((chat) => titleOf(chat))).toEqual(["First question"]);
    const [gone] = panel.asking.remove([panel.asking.past[0]?.id ?? ""]);
    expect([panel.on.chats.size, panel.on.records.size]).toEqual([0, 0]);
    act(() => panel.asking.putBack(gone ? [gone] : []));
    await press("Chats");
    await press(/^First question/);
    await ask("More");
    expect(panel.sent.at(-1)).toContain("You: First answer");
  });

  it("the next question goes to one with the notes that the person lets it have now", async () => {
    const panel = setUp(PIE);
    await answered(panel, "First", "Yes");
    await act(async () => panel.asking.reachChanged());
    expect(panel.connection.close).toHaveBeenCalled();
    await ask("Second");
    expect(panel.connects.mock.calls.map(([, goesOn]) => goesOn)).toEqual([false, true]);
    expect(panel.sent.at(-1)).toContain("text of Pie");
  });

  it("when they are not to be kept, nothing is, by Claude Code neither", async () => {
    const panel = setUp(PIE);
    const set = async (on: boolean) => {
      panel.on.set(on);
      await act(async () => panel.asking.keepsChanged());
    };
    const asked = () => [...panel.on.chats.values()].map(({ turns }) => turns.map((t) => t.asked));
    await answered(panel, "Kept", "Yes");
    // Off and on again with nothing said in between: the same chat, with the same record.
    await set(false);
    // This starts a program that writes no record.
    type_("K");
    await act(async () => {});
    await set(true);
    await ask("Kept too");
    expect(panel.connects.mock.calls.map(([, goesOn]) => goesOn)).toEqual([false, false, true]);
    await says(panel, "As far as it got");
    await set(false);
    expect([...panel.on.chats.values()][0]?.turns[1]).toMatchObject({
      state: "stopped",
      parts: [{ text: "As far as it got" }],
    });
    await answered(panel, "Private", "No");
    expect(panel.connects.mock.calls.at(-1)).toEqual([null, false]);
    expect(panel.sent.at(-1)).toContain("You: Yes");
    // Nor when they are to be kept again: what was private stays so until there is another chat.
    await set(true);
    await answered(panel, "Still private", "No");
    expect(asked()).toEqual([["Kept", "Kept too"]]);
    await press("New chat");
    await answered(panel, "Another", "Yes");
    expect(asked()).toEqual([["Kept", "Kept too"], ["Another"]]);
    await set(false);
    await reopened(panel);
    expect(screen.queryByText("Another")).toBeNull();
    await press("Chats");
    expect(screen.getByText(/Chats are not being kept/)).toBeTruthy();
    await press(/^Another/);
    expect(screen.getByText("Yes")).toBeTruthy();
  });

  it("a suggestion that was decided meanwhile says so, and Claude hears of it", async () => {
    const before = setUp(PIE);
    await ask("Make it 4 stars");
    await calls(before, "change_note", { path: PIE.path }, waitsIn(1));
    await done(before);
    before.asking.chat.close();
    cleanup();
    const panel = setUp(PIE, before.on);
    panel.decidedElsewhere.add("_suggestions/1.md");
    await act(() => panel.asking.restore());
    expect(screen.getByText(/decided outside this chat/)).toBeTruthy();
    await ask("And now?");
    expect(panel.sent[0]).toContain("<decided>approved or rejected the change to dishes/Pie.md");
  });

  it("the oldest go when there are many, and commands alone are no chat", async () => {
    const on = computer();
    const turn = { again: false, about: "", parts: [], wrote: false, state: "done" as const };
    for (let n = 0; n < MOST; n++) {
      const turns = [{ ...turn, id: 0, asked: `Question ${n}` }];
      const chat = {
        id: `c${n}`,
        changed: n,
        session: `s${n}`,
        isWhole: true,
        queue: [],
        turns,
        shown: [],
        decisions: [],
        about: null,
      };
      on.chats.set(chat.id, chat);
      on.records.add(chat.session);
    }
    const panel = setUp(PIE, on);
    await act(() => panel.asking.restore());
    await answered(panel, "/usage", "Little");
    expect(on.chats.size).toBe(MOST);
    await answered(panel, "One more", "Yes");
    expect(on.chats.size).toBe(MOST);
    expect([on.chats.has("c0"), on.records.has("s0"), on.chats.has("c1")]).toEqual([false, false, true]);
    expect(panel.asking.past[0] && titleOf(panel.asking.past[0])).toBe("One more");
  });

  it("the day of a chat is the person's own", () => {
    const now = new Date(2026, 0, 2, 0, 30);
    const at = (...day: [number, number, number, number]) => whenOf(new Date(...day).getTime(), now);
    expect(at(2026, 0, 2, 0)).toBe("Today");
    expect(at(2026, 0, 1, 23)).toBe("Yesterday");
    expect(at(2025, 11, 20, 9)).toBe("Dec 20, 2025");
    expect(whenOf(new Date(2026, 0, 2).getTime(), new Date(2026, 5, 1))).toBe("Jan 2");
  });
});
