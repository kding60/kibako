import type { DetailSpec } from "@core/vault/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useImperativeHandle, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChecklistBlock } from "../src/blocks/checklist.tsx";
import { DetailPageRenderer } from "../src/detail-page-renderer.tsx";
import { type EditorProps, ViewHostContext } from "../src/host.ts";
import { calloutAt } from "../src/utils/callout.ts";
import { placeIn } from "../src/utils/caret.ts";
import { logOrder } from "../src/utils/log-order.ts";
import { placeInTables } from "../src/utils/table.ts";
import type { WriteResult } from "../src/write.tsx";

const config: DetailSpec = {
  header: { title: "data.title", subtitle: "data.where", badges: ["data.tags"] },
  strip: [
    { type: "stat_row", stats: [{ field: "data.cost", label: "Cost", renderer: "number", unit: "g" }] },
  ],
  edits: [
    { field: "data.where", label: "Where", kind: "text", required: true },
    { field: "data.tags", label: "Tags", kind: "list" },
    { field: "data.cost", label: "Cost", kind: "number" },
    { field: "data.took", label: "Took", kind: "minutes" },
    { field: "data.site", label: "Site", kind: "link" },
  ],
  main: [
    { type: "markdown", title: "About", field: "data.about" },
    { type: "checklist", title: "To do", field: "data.todo", label_key: "what", checked_key: "done" },
    { type: "numbered_steps", title: "Method", field: "data.method" },
    {
      type: "key_value",
      fields: [
        { field: "data.took", label: "Took", renderer: "duration" },
        { field: "data.site", label: "Site", renderer: "link" },
      ],
    },
  ],
};
const FULL = {
  title: "Pier",
  where: "Bath",
  tags: ["old", "sea"],
  cost: 12,
  took: 90,
  site: "https://a.example",
  about: "Long and **windy**.",
  todo: [{ what: "Book it", done: false }],
};
const SOURCE = {
  "data.where": "[[Bath]]",
  "data.about": "Long and **windy**.",
  "data.todo": "- [ ] Book it",
};

function Editor({ value, at, item, label, focus, onChange, onLeave }: EditorProps) {
  const [words, setWords] = useState(value);
  useImperativeHandle(focus, () => () => undefined);
  return (
    <textarea
      aria-label={label}
      data-at={at ?? "end"}
      data-item={item}
      value={words}
      onChange={(e) => {
        setWords(e.target.value);
        onChange(e.target.value);
      }}
      onBlur={onLeave}
    />
  );
}

const save = vi.fn<(field: string, was: string, words: string) => Promise<WriteResult>>();
const rename = vi.fn();
const patch = vi.fn();
const notify = vi.fn();
const hold = vi.fn();
const lost = vi.fn();
beforeEach(() => {
  for (const f of [save, rename, patch, notify, hold, lost]) f.mockReset();
  save.mockImplementation(async (field, _was, words) => ({ ok: true, field, words }));
  rename.mockResolvedValue({ ok: true });
  patch.mockResolvedValue({ ok: true });
});

function Page({ data = FULL }: { data?: Record<string, unknown> }) {
  return (
    <ViewHostContext value={{ Markdown: ({ value }) => value, words: (p) => p, notify, Editor }}>
      <DetailPageRenderer
        data={{ id: "a", type: "place", data }}
        config={config}
        patchField={patch}
        writing={{
          source: SOURCE,
          save,
          rename,
          hold,
          lost,
          attach: async () => ({ ok: true, link: "[[a.jpg]]" }),
        }}
        now={new Date("2026-12-06T12:00:00Z")}
        timeZone="UTC"
      />
    </ViewHostContext>
  );
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const leave = (label: string) => fireEvent.blur(screen.getByRole("textbox", { name: label }));

describe("writing in a section", () => {
  it("starts where its words are pressed, and saves when it is left", async () => {
    render(<Page />);
    fireEvent.click(screen.getByText(/Long and/));
    expect(hold).toHaveBeenLastCalledWith(true);
    type("About", "Short.");
    leave("About");
    await waitFor(() => expect(save.mock.calls).toEqual([["data.about", "Long and **windy**.", "Short."]]));
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(hold).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole("button", { name: "Edit About" })).toHaveFocus();
  });

  it("saves while the person pauses, going on from what it saved", async () => {
    vi.useFakeTimers();
    try {
      render(<Page />);
      press("Edit About");
      type("About", "One");
      await act(() => vi.advanceTimersByTimeAsync(2000));
      type("About", "One two");
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(save.mock.calls).toEqual([
        ["data.about", "Long and **windy**.", "One"],
        ["data.about", "One", "One two"],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("saves what was written when the page goes", () => {
    const { unmount } = render(<Page />);
    press("Edit About");
    type("About", "One");
    unmount();
    return waitFor(() => expect(save).toHaveBeenCalledWith("data.about", "Long and **windy**.", "One"));
  });

  it("asks which to keep when somebody else changed it", async () => {
    render(<Page />);
    press("Edit About");
    type("About", "Mine");
    save.mockResolvedValueOnce({
      ok: false,
      message: "Changed.",
      now: { field: "data.about", words: "Theirs" },
    });
    leave("About");
    await screen.findByText("Changed.");
    expect(screen.getByRole("textbox", { name: "About" })).toHaveValue("Mine");
    expect(screen.getByRole("alert")).toHaveTextContent("It now says:Theirs");
    // Another section doesn't take the place of words that are not saved.
    save.mockResolvedValueOnce({
      ok: false,
      message: "Changed.",
      now: { field: "data.about", words: "Theirs" },
    });
    press("Edit To do");
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("textbox")).toHaveValue("Mine");
    press("Keep what I wrote");
    await waitFor(() => expect(save).toHaveBeenLastCalledWith("data.about", "Theirs", "Mine"));
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  });

  it("keeps the words there when they can't be saved, until they are given up", async () => {
    render(<Page />);
    press("Edit About");
    type("About", "```");
    save.mockResolvedValue({ ok: false, message: "No." });
    leave("About");
    await screen.findByText("No.");
    press("Discard what I wrote");
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(screen.getByText(/Long and/)).toBeInTheDocument();
  });

  it("gives back what could not be saved when the page goes", async () => {
    const { unmount } = render(<Page />);
    press("Edit About");
    type("About", "```");
    save.mockResolvedValue({ ok: false, message: "No." });
    unmount();
    await waitFor(() => expect(lost).toHaveBeenCalledWith("About", "```"));
  });

  it("takes nothing away while the person pauses with nothing there", async () => {
    vi.useFakeTimers();
    try {
      render(<Page />);
      press("Edit About");
      type("About", "");
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(save).not.toHaveBeenCalled();
      leave("About");
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(save).toHaveBeenCalledWith("data.about", "Long and **windy**.", "");
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves the box of a task for ticking", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Book it" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("data.todo", { what: "Book it", done: true }, 0));
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByText("Book it"));
    expect(screen.getByRole("textbox", { name: "To do" })).toHaveValue("- [ ] Book it");
  });

  it("starts a section the note has not, and one with a heading of their own", async () => {
    render(<Page />);
    const add = (label: string) => {
      const menu = screen.getByRole("combobox", { name: "Add detail" });
      const option = [...menu.querySelectorAll("option")].find((o) => o.textContent === label);
      fireEvent.change(menu, { target: { value: option?.value } });
    };
    add("Method");
    expect(screen.getByRole("textbox", { name: "Method" })).toHaveValue("1. ");
    // Opened and left: nothing was written.
    leave("Method");
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    add("A heading of my own…");
    type("opening words", "## Tides\nHigh at six.");
    leave("opening words");
    await waitFor(() => expect(save.mock.calls).toEqual([["data.new", "", "## Tides\nHigh at six."]]));
  });
});

describe("typing a value", () => {
  it("renames the note from its title", async () => {
    render(<Page />);
    press("Pier");
    type("Title", "Pier ");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Pier" })).toHaveFocus();
    press("Pier");
    type("Title", " Old  pier ");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(rename.mock.calls).toEqual([["Old pier"]]));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Old pier");
  });

  it("shows words with their markup, minutes in words, and saves once", async () => {
    render(<Page />);
    press(/^Change where/);
    expect(screen.getByRole("textbox", { name: "Where" })).toHaveValue("[[Bath]]");
    type("Where", "Bristol");
    leave("Where");
    press(/^Change took/);
    expect(screen.getByRole("textbox", { name: "Took" })).toHaveValue("1 h 30 min");
    leave("Took");
    press(/^Change cost/);
    type("Cost", "");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    press("Change site");
    type("Site", "b.example");
    leave("Site");
    await waitFor(() =>
      expect(patch.mock.calls).toEqual([
        ["data.where", "Bristol"],
        ["data.cost", null],
        ["data.site", "b.example"],
      ]),
    );
  });

  it("leaves a value that changed elsewhere while it was only looked at", async () => {
    const { rerender } = render(<Page />);
    press(/^Change took/);
    rerender(<Page data={{ ...FULL, took: 5 }} />);
    leave("Took");
    press(/^Change tags/);
    rerender(<Page data={{ ...FULL, tags: ["old", "sea", "theirs"] }} />);
    type("Add to tags", "mine");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    await waitFor(() => expect(patch.mock.calls).toEqual([["data.tags", ["old", "sea", "theirs", "mine"]]]));
  });

  it("puts names in a list and takes them out", async () => {
    render(<Page />);
    press(/^Change tags/);
    press("Take out old");
    type("Add to tags", "windy, sea,");
    type("Add to tags", "wet");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(patch.mock.calls).toEqual([["data.tags", ["sea", "windy", "wet"]]]));
  });
});

it("leaves room for the servings under the heading the note has", () => {
  render(
    <ChecklistBlock
      block={{
        title: "Needs",
        field: "data.needs",
        label_key: "what",
        scalable: true,
        servings_field: "data.serves",
      }}
      data={{ needs: [{ what: "2 eggs" }], serves: 2 }}
      patchField={patch}
      now={new Date("2026-12-06T12:00:00Z")}
      timeZone="UTC"
      editor="the editor"
      heading="Everything to buy before Sunday"
    />,
  );
  expect(screen.getByText("Everything to buy before Sunday").closest("[aria-hidden]")).not.toBeNull();
  expect(screen.queryByText("Needs")).toBeNull();
});

describe("logOrder", () => {
  const kept = "- 2026-12-01: a\n  more\n- 2026-12-01: b\n\n- 2026-12-05: c";
  it("reads a log newest first, and puts it back as it was", () => {
    const { words, back, placeOf } = logOrder(kept);
    expect(words).toBe("- 2026-12-05: c\n- 2026-12-01: a\n  more\n- 2026-12-01: b\n");
    expect(back(words)).toBe(`${kept}`);
    expect([0, 1, 2].map(placeOf)).toEqual([1, 2, 0]);
    expect(back(`- 2026-12-09: new\n${words}`)).toBe(`${kept}\n- 2026-12-09: new`);
  });
  it("leaves the heading where it is", () => {
    const { words, back } = logOrder(`## Log\n\n${kept}`);
    expect(words).toBe("## Log\n\n- 2026-12-05: c\n- 2026-12-01: a\n  more\n- 2026-12-01: b\n");
    expect(back(words)).toBe(`## Log\n\n${kept}`);
    expect(back("## Diary\n- 2026-12-05: c\n- 2026-12-01: a")).toBe(
      "## Diary\n- 2026-12-01: a\n- 2026-12-05: c",
    );
  });
  it("ends where another heading starts", () =>
    expect(
      logOrder("- 2026-12-01: a\n- 2026-12-05: b").back("- 2026-12-05: b\n- 2026-12-01: a\n\n## Mine\n- x"),
    ).toBe("- 2026-12-01: a\n- 2026-12-05: b\n\n## Mine\n- x"));
  it("goes on after a line of code that looks like a heading", () => {
    const { back } = logOrder("- 2026-12-01: a\n- 2026-12-05: b");
    const inside = "- 2026-12-05: b\n- 2026-12-01: a\n~~~\n## no heading\n~~~\n- 2026-11-01: z";
    expect(back(inside)).toBe("- 2026-11-01: z\n- 2026-12-01: a\n~~~\n## no heading\n~~~\n- 2026-12-05: b");
  });
  it.each(["- 2026-12-05: c\n- 2026-12-01: a", "- a\n- 2026-12-01: b", "words\n- 2026-12-01: b"])(
    "leaves another order alone: %j",
    (words) => expect(logOrder(words).words).toBe(words),
  );
});

describe("placeIn", () => {
  const at = (source: string, item: number | null, letters: number, dated = false) => {
    const place = placeIn(source, { item, letters, dated });
    return `${source.slice(0, place)}|${source.slice(place)}`;
  };
  it.each([
    [at("Long **and** windy", null, 7), "Long **and|** windy"],
    [at("See [[Priya Raman|Priya]] now", null, 5), "See [[Priya Raman|Pr|iya]] now"],
    [at("See [her](https://a.example) now", null, 7), "See [her](https://a.example) n|ow"],
    [at("- [ ] one\n- [x] two", 1, 1), "- [ ] one\n- [x] t|wo"],
    [at("1. one\n2. two", 1, 0), "1. one\n2. |two"],
    [at("- 2026-12-01: Lunch\n- 2026-12-02: Tea", 1, 2, true), "- 2026-12-01: Lunch\n- 2026-12-02: Te|a"],
    [at("## Mine\n\nx y", null, 5), "## Mine\n\nx| y"],
    [at("one", null, 99), "one|"],
    [at("## Mine\n- one\n- two", 1, 2), "## Mine\n- one\n- tw|o"],
    [at("a\n\n```py\n# b\n```\n\n---\n\ncd", null, 4), "a\n\n```py\n# b\n```\n\n---\n\nc|d"],
    [at("> [!note]- One\n> two", null, 4), "> [!note]- One\n> t|wo"],
    [at("> [!note] T\n> one\n>\n>two", null, 5), "> [!note] T\n> one\n>\n>t|wo"],
    [at("> [!note] 1. Why\n> so", null, 6), "> [!note] 1. Why\n> s|o"],
    [
      at("> [!note] T\n> > ```\n> > x\n> > ```\n> so", null, 3),
      "> [!note] T\n> > ```\n> > x\n> > ```\n> s|o",
    ],
    [at("> one\n> [!note] two", null, 11), "> one\n> [!note] t|wo"],
    [at("> ```\n> x\n\n**so** it", null, 3), "> ```\n> x\n\n**so|** it"],
    [at("> [!tip]\n> two", null, 4), "> [!tip]\n> t|wo"],
    [at("> [!tip]\n> ```\n> > x\n> ```\nyz", null, 6), "> [!tip]\n> ```\n> > x\n> ```\ny|z"],
    [at("| A | B |\n| --- | :-: |\n| fog | six |", null, 4), "| A | B |\n| --- | :-: |\n| fo|g | six |"],
  ])("%s", (found, wanted) => expect(found).toBe(wanted));
});

describe("calloutAt", () => {
  it.each([
    ["> [!note] A\n| not a table", 2],
    ["> [!note] A\n| a | b |\n| --- | --- |", 1],
    ["> [!note] A\nmore\n\nx", 2],
  ])("goes on until something else starts: %j", (words, lines) =>
    expect(calloutAt(words.split("\n"), 0)).toBe(lines),
  );
});

describe("placeInTables", () => {
  const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const root = document.createElement("div");
  root.innerHTML = `<table>${row("A", "B")}${row("c", "")}</table><blockquote><table>${row("D", "E")}${row("f", "g")}</table></blockquote>`;
  const at = (source: string, cell: number) => {
    const target = root.querySelectorAll("td")[cell] as Element;
    const place = placeInTables(root, source, { target, clientX: 0, clientY: 0 });
    return place === null ? null : `${source.slice(0, place)}^${source.slice(place)}`;
  };
  const one = "x\n\n| A | B |\n|---|---|\n| c |  |\n\n";
  it.each([
    [at(`${one}> | D | E |\n> |---|---|\n> | f | g |`, 3), "| c | ^ |"],
    [at(`${one}> | D | E |\n> |---|---|\n> | f | g |`, 7), "> | f | g^ |"],
    [at(`${one}D | E\n--- | ---\nf | g`, 6), "f^ | g"],
  ])("is in the cell that was pressed: %s", (found, wanted) => expect(found).toContain(wanted));
  it("says nothing when it can't tell the tables apart", () => expect(at(one, 0)).toBeNull());
});
