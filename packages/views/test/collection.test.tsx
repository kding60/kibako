import { type BrowseState, type CollectionSpec, type Look, PLAIN_LOOK } from "@core/vault/view";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vitest";
import { CollectionView, type CollectionViewProps } from "../src/collection-view.tsx";
import { DetailPageRenderer } from "../src/detail-page-renderer.tsx";
import { ViewHostContext } from "../src/host.ts";
import { LookMenu } from "../src/look-menu.tsx";
import type { ViewRecord } from "../src/types.ts";

const known = { type: "practice", field: "data.known", label: "Known", max: 5 } as const;
const STAR = [{ field: "data.star", label: "Star", ticked: true as const }];
const config: CollectionSpec = {
  cards: {
    header: {
      title: "data.title",
      right: [{ type: "toggle", field: "data.star", label: "Star", icon: "bookmark" }],
    },
    body: [known],
  },
  sections: { groups: [], rest: { title: "All cards", letters: true } },
  browse: {
    practice: { field: "data.known", label: "Known" },
    filters: [{ field: "data.level", label: "Level" }, ...STAR],
    sorts: [{ field: "data.number", label: "Number", by: "number" }],
  },
};
const record = (title: string, data: Record<string, unknown>): ViewRecord => ({
  id: title,
  type: "card",
  title,
  data: { title, ...data },
});
const records = [
  record("Atoi", { number: 8, level: "medium" }),
  record("Trie", { number: 208, level: "medium", known: 4 }),
  record("Two Sum", { number: 1, level: "easy" }),
];
const patchField = vi.fn().mockResolvedValue({ ok: true });
const View = (props: Partial<CollectionViewProps>) => (
  <CollectionView
    records={records}
    config={config}
    actions={{ detailHref: (r) => `#${r.id}`, patchField }}
    now={new Date("2026-12-06T12:00:00Z")}
    timeZone="UTC"
    onBrowse={() => undefined}
    {...props}
  />
);
const listed = () => screen.getAllByRole("link").map((a) => a.textContent);

describe("CollectionView", () => {
  it("opens in the type's first order, and by name shows its letters", () => {
    render(<View />);
    expect(listed()).toEqual(["Two Sum", "Atoi", "Trie"]);
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "" } });
    expect(listed()).toEqual(["Atoi", "Trie", "Two Sum"]);
    expect(screen.getByRole("heading", { name: "A" })).toBeInTheDocument();
  });

  it("puts the order in the page's header, whatever else there is to choose", () => {
    const slot = document.body.appendChild(document.createElement("span"));
    const kind = [{ field: "data.kind", label: "Kind" }];
    const only = { ...config, browse: { filters: kind, sorts: config.browse?.sorts ?? [] } };
    const inHeader: CollectionViewProps["inHeader"] = (order) => createPortal(order, slot);
    const { rerender } = render(<View config={only} inHeader={inHeader} />);
    fireEvent.change(within(slot).getByLabelText("Sort by"), { target: { value: "" } });
    expect(listed()).toEqual(["Atoi", "Trie", "Two Sum"]);
    const order = within(slot).getByLabelText("Sort by");
    order.focus();
    // With one to filter by, that stands above the notes and the order stays where it was.
    rerender(
      <View config={only} inHeader={inHeader} records={[...records, record("Heap", { kind: "tree" })]} />,
    );
    expect(screen.getAllByLabelText("Sort by")).toEqual([order]);
    expect(order).toHaveFocus();
    expect(screen.getByLabelText("Sort by")).toHaveValue("");
    expect(within(slot).queryByLabelText("Kind")).toBeNull();
    expect(screen.getByLabelText("Kind")).toBeInTheDocument();
    slot.remove();
  });

  it("leaves no empty line above the notes when the only tab is not worth showing", () => {
    const tabs = [{ field: "data.level", label: "Level", tabs: true as const }];
    const one = { ...config, browse: { filters: tabs, sorts: config.browse?.sorts ?? [] } };
    const of = (level: string, title: string) => record(title, { level });
    const { container, rerender } = render(
      <View config={one} inHeader={() => null} records={[of("easy", "A"), of("easy", "B")]} />,
    );
    expect(container.querySelector(".mb-6")).toBeNull();
    rerender(<View config={one} inHeader={() => null} records={[of("easy", "A"), of("hard", "B")]} />);
    expect(container.querySelector(".mb-6")).toHaveTextContent("Easy 1");
  });

  it("narrows, says how many are left, picks from those, and keeps the choice", () => {
    const onBrowse = vi.fn();
    const onPick = vi.fn();
    render(<View onBrowse={onBrowse} onPick={onPick} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Known" }), { target: { value: "new" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Level" }), { target: { value: "medium" } });
    expect(listed()).toEqual(["Atoi"]);
    expect(screen.getByRole("status")).toHaveTextContent("1 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Pick one at random" }));
    expect(onPick).toHaveBeenCalledWith([records[0]]);
    expect(onBrowse).toHaveBeenLastCalledWith({
      seen: "new",
      filters: { "data.level": "medium" },
      sort: "data.number",
    });
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(listed()).toHaveLength(3);
    expect(document.body).not.toHaveFocus();
  });

  it("tabs choose with one press, and the rest of the bar counts within the tab", () => {
    const filters = [{ field: "data.level", label: "Level", tabs: true as const }, ...STAR];
    const tabbed = { ...config, browse: { filters, sorts: [] } };
    const starred = records.map((r) => (r.title === "Trie" ? { ...r, data: { ...r.data, star: true } } : r));
    render(<View config={tabbed} records={starred} />);
    const tab = (name: string) =>
      within(screen.getByRole("group", { name: "Level" })).getByRole("button", { name });
    expect(tab("All 3")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tab("Medium 2"));
    expect(listed()).toEqual(["Atoi", "Trie"]);
    expect(tab("Medium 2")).toHaveAttribute("aria-pressed", "true");
    // The tab itself says so; there is nothing more to undo.
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Star 1" }));
    expect(screen.getByRole("status")).toHaveTextContent("1 of 2");
    expect(tab("Easy 0")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(listed()).toEqual(["Atoi", "Trie"]);
    fireEvent.click(tab("All 3"));
    expect(listed()).toHaveLength(3);
  });

  it("cards stand under the options they share, and don't say again what is said above them", () => {
    const sorts = [
      { field: "data.level", label: "Level", by: "value" as const, order: ["medium", "easy"] },
      { field: "data.number", label: "Number", by: "number" as const },
    ];
    const cards = { header: { title: "data.title", subtitle: "data.level" }, body: [] };
    const filters = [{ field: "data.level", label: "Level", order: ["medium", "easy"], tabs: true as const }];
    const plain = record("Unsorted", {});
    const props = { config: { cards, browse: { filters, sorts } } };
    const { rerender } = render(<View {...props} records={[...records, plain]} />);
    const headings = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    const card = () => screen.getByRole("link", { name: "Atoi" }).closest("article");
    expect(headings()).toEqual(["medium2", "easy1", "No level1"]);
    expect(card()).toHaveTextContent(/^Atoi$/);
    // Changed from outside, it moves to another heading and keeps the focus.
    screen.getByRole("link", { name: "Atoi" }).focus();
    rerender(
      <View
        {...props}
        records={[record("Atoi", { number: 8, level: "easy" }), ...records.slice(1), plain]}
      />,
    );
    expect(headings()).toEqual(["medium1", "easy2", "No level1"]);
    expect(screen.getByRole("link", { name: "Atoi" })).toHaveFocus();
    rerender(<View {...props} records={[...records, plain]} />);
    // In another order the card says it itself.
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "data.number" } });
    expect(headings()).toEqual(["Two Sum", "Atoi", "Trie", "Unsorted"]);
    expect(card()).toHaveTextContent("Atoimedium");
    fireEvent.click(screen.getByRole("button", { name: "Medium 2" }));
    expect(card()).toHaveTextContent(/^Atoi$/);
  });

  describe("the ticked ones above the list", () => {
    const task = (what: string) => [{ what, done: false }];
    const rule = {
      when: "open_item",
      field: "data.todo",
      label_key: "what",
      date_key: "due",
      done_key: "done",
      due: "undated",
      label: "To do",
    } as const;
    const led: CollectionSpec = {
      cards: config.cards,
      browse: { filters: STAR, sorts: [], by_name: true },
      sections: {
        first: { field: "data.star", title: "Stars" },
        groups: [{ title: "Waiting", rules: [rule] }],
        rest: { title: "All cards", letters: true },
      },
    };
    const some = [
      record("Trie", { star: true }),
      record("Atoi", { star: true, todo: task("Redo") }),
      record("Two Sum", {}),
      record("Old", { star: true, archived: true }),
    ];
    const headings = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

    it("stand there by name, whatever else is said of them, and in the list too", () => {
      render(<View config={led} records={some} />);
      expect(headings()).toEqual(["Waiting1", "Stars2", "All cards3"]);
      expect(listed()).toEqual(["Atoi", "Atoi", "Trie", "Atoi", "Trie", "Two Sum"]);
      // With only those chosen, the list is all of them already.
      fireEvent.click(screen.getByRole("button", { name: /^Star \d/ }));
      expect(headings()).toEqual(["Waiting1", "All cards2"]);
    });

    it.each([
      ["with something to choose", led],
      ["with nothing to choose", { cards: led.cards, sections: led.sections } as CollectionSpec],
    ])("leave without taking the focus down the page, %s", (_, config) => {
      const { rerender } = render(<View config={config} records={some} />);
      const stars = () => within(screen.getByRole("region", { name: /^Stars/ }));
      stars().getAllByRole("button", { name: "Star" })[0]?.focus();
      const [trie, atoi, ...others] = some as [ViewRecord, ViewRecord, ...ViewRecord[]];
      rerender(
        <View
          config={config}
          records={[trie, { ...atoi, data: { ...atoi.data, star: false } }, ...others]}
        />,
      );
      expect(stars().getByRole("link", { name: "Trie" }).closest("li")).toContainElement(
        document.activeElement as HTMLElement,
      );
    });
  });

  it("a ticked note says above the list what a heading says for it below, in the order of its number", () => {
    const order = ["medium", "easy"];
    const cards = { header: { title: "data.title", subtitle: "data.level" }, body: [] };
    const sections: CollectionSpec["sections"] = {
      first: { field: "data.star", title: "Stars" },
      groups: [],
      rest: { title: "All", letters: true },
    };
    const browse: CollectionSpec["browse"] = {
      filters: [],
      sorts: [{ field: "data.level", label: "Level", by: "value", order }],
    };
    const some = [
      record("10. Ten", { star: true, level: "easy" }),
      record("2. Two", { star: true, level: "easy" }),
      record("3. Three", { level: "medium" }),
    ];
    const above = () =>
      within(screen.getByRole("region", { name: /^Stars/ }))
        .getAllByRole("listitem")
        .map((row) => row.textContent);
    const { rerender } = render(<View config={{ cards, sections, browse }} records={some} />);
    expect(above()).toEqual(["2. Twoeasy", "10. Teneasy"]);
    rerender(<View config={{ cards, sections }} records={some} />);
    expect(above()).toEqual(["2. Twoeasy", "10. Teneasy"]);
  });

  it("when a note leaves from both places, the next in the list has the focus", () => {
    const first = { field: "data.star", title: "Stars" };
    const sections = { first, groups: [], rest: { title: "All", letters: true } };
    const some = ["Ann", "Bob", "Cy"].map((name, i) => record(name, { star: i === 0, number: i }));
    const { rerender } = render(<View config={{ ...config, sections }} records={some} />);
    screen.getAllByRole("link", { name: "Ann" })[1]?.focus();
    rerender(<View config={{ ...config, sections }} records={some.slice(1)} />);
    expect(screen.getByRole("link", { name: "Bob" }).closest("li")).toContainElement(
      document.activeElement as HTMLElement,
    );
  });

  it("tall covers wait for the first picture, and leave the excerpt to the page", () => {
    const cover = {
      field: "data.title",
      photo_field: "data.front",
      label_field: "data.level",
      icon: "books" as const,
      tall: true as const,
    };
    const subtitle = { fields: ["data.level", "data.number"], separator: " · " };
    const body = [{ type: "excerpt" as const, field: "data.said" }];
    const cards = { cover, header: { title: "data.title", subtitle }, body };
    const [atoi, ...others] = records.map((r) => ({ ...r, data: { ...r.data, said: "Liked it" } }));
    const { container, rerender } = render(
      <View config={{ cards }} records={[atoi, ...others] as typeof records} />,
    );
    const card = () => screen.getByRole("link", { name: "Atoi" }).closest("article");
    expect(container.querySelector("[data-cover]")).toBeNull();
    expect(card()).toHaveTextContent("Atoimedium · 8Liked it");
    // The lines of an index have no cover: they keep the word that would be on it.
    const { sections } = config;
    rerender(<View config={{ cards, sections }} records={records} />);
    expect(screen.getByRole("link", { name: "Atoi" }).closest("li")).toHaveTextContent(/medium/i);
    const front = { ...atoi, data: { ...atoi?.data, front: { src: "a.svg", alt: "Atoi" } } };
    rerender(<View config={{ cards }} records={[front, ...others] as typeof records} />);
    expect(container.querySelectorAll('[data-cover="photo"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-cover="tint"]')).toHaveLength(2);
    expect(card()).toHaveTextContent("mediumAtoi8");
    expect(card()).not.toHaveTextContent("Liked it");
  });

  it("a bookmark is set from its row, and one press shows only those", async () => {
    render(<View records={[...records.slice(0, 2), record("Two Sum", { number: 1, star: true })]} />);
    const atoi = screen.getByRole("link", { name: "Atoi" }).closest("li") as HTMLElement;
    fireEvent.click(within(atoi).getByRole("button", { name: "Star" }));
    await waitFor(() => expect(patchField).toHaveBeenLastCalledWith(records[0], "data.star", true));
    fireEvent.click(screen.getByRole("button", { name: "Star 1" }));
    expect(listed()).toEqual(["Two Sum"]);
  });

  it("a rated note leaves the new ones, and the next one has the focus", () => {
    const browse = { seen: "new", filters: {}, sort: "data.number" } as const;
    const { rerender } = render(<View browse={browse} />);
    screen.getAllByRole("slider")[0]?.focus();
    rerender(
      <View browse={browse} records={[...records.slice(0, 2), record("Two Sum", { number: 1, known: 3 })]} />,
    );
    expect(listed()).toEqual(["Atoi"]);
    expect(screen.getByRole("slider")).toHaveFocus();
  });
});

describe("archived notes", () => {
  const all = [...records, record("Old one", { number: 3, level: "hard", archived: true })];
  const choose = (value: string) =>
    fireEvent.change(screen.getByLabelText("Archived"), { target: { value } });

  it("are out of sight, and of every count, until they are asked for", () => {
    const onBrowse = vi.fn();
    render(<View records={all} onBrowse={onBrowse} />);
    expect(listed()).toEqual(["Two Sum", "Atoi", "Trie"]);
    expect(within(screen.getByLabelText("Level")).queryByText(/Hard/)).toBeNull();
    choose("with");
    expect(listed()).toEqual(["Two Sum", "Old one", "Atoi", "Trie"]);
    expect(screen.getAllByText("Archived", { selector: "p" })).toHaveLength(1);
    expect(within(screen.getByLabelText("Level")).getByText("Hard (1)")).toBeInTheDocument();
    choose("only");
    expect(listed()).toEqual(["Old one"]);
    expect(onBrowse).toHaveBeenLastCalledWith(expect.objectContaining({ archived: "only" }));
    choose("");
    expect(listed()).toEqual(["Two Sum", "Atoi", "Trie"]);
  });

  it("counts them within the other choices, and Show all takes every choice back", () => {
    render(<View records={all} />);
    choose("only");
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "hard" } });
    expect(within(screen.getByLabelText("Archived")).getByText("Only archived (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(listed()).toEqual(["Two Sum", "Atoi", "Trie"]);
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "easy" } });
    expect(within(screen.getByLabelText("Archived")).getByText("Only archived (0)")).toBeInTheDocument();
  });

  it("after the last one is taken out, the next is not all there is to see", () => {
    const { rerender } = render(<View records={all} />);
    choose("only");
    rerender(<View records={records} />);
    rerender(<View records={all} />);
    expect(listed()).toEqual(["Two Sum", "Atoi", "Trie"]);
  });

  it("have no menu when there are none", () => {
    render(<View browse={{ seen: "all", filters: {}, sort: "", archived: "only" }} />);
    expect(screen.queryByLabelText("Archived")).toBeNull();
    expect(listed()).toHaveLength(3);
  });

  it("can be asked for without anything else to choose, and from a page with nothing else", () => {
    const { browse: _, ...plain } = config;
    const { unmount } = render(<View records={all} config={plain} />);
    expect(listed()).not.toContain("Old one");
    choose("only");
    expect(listed()).toEqual(["Old one"]);
    unmount();
    render(<View records={all.slice(-1)} />);
    fireEvent.click(screen.getByRole("button", { name: "Show archived" }));
    expect(listed()).toEqual(["Old one"]);
    expect(document.body).not.toHaveFocus();
  });
});

describe("the day to practise again", () => {
  const review = { field: "data.review", label: "Review" };
  const page = (data: Record<string, unknown>) => (
    <DetailPageRenderer
      data={record("Atoi", data)}
      config={{ header: { title: "data.title" }, strip: [{ ...known, review }], main: [] }}
      patchField={patchField}
      now={new Date("2026-12-06T12:00:00Z")}
      timeZone="UTC"
    />
  );
  const choose = (value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name: /^Review/ }), { target: { value } });

  it("is set in two presses, sooner the less it is known, and shown at once", async () => {
    const { rerender } = render(page({ known: 2 }));
    expect(screen.getByRole("option", { name: "In 3 days (suggested)" })).toBeInTheDocument();
    choose("3");
    expect(patchField).toHaveBeenLastCalledWith(
      "data.review",
      { what: "Do it again", due: "2026-12-09" },
      undefined,
    );
    expect(screen.getByRole("combobox", { name: "Review: Wednesday" })).toBeInTheDocument();
    // Before the note is read again a second choice would be a second task.
    const calls = patchField.mock.calls.length;
    choose("7");
    expect(patchField.mock.calls).toHaveLength(calls);
    await act(async () =>
      rerender(page({ review: [{ what: "Do it again", done: false, due: "2026-12-09" }] })),
    );
    choose("7");
    expect(patchField).toHaveBeenLastCalledWith("data.review", { what: "Do it again", due: "2026-12-13" }, 0);
  });

  it("says when it is late, and only takes away what it wrote itself", () => {
    const { rerender } = render(
      page({
        review: [
          { what: "Do it again", done: true },
          { what: "By heart", done: false, due: "2026-12-03" },
        ],
      }),
    );
    expect(screen.getByRole("combobox", { name: "Review: was due 3 days ago" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /suggested|No review/ })).not.toBeInTheDocument();
    rerender(page({ review: [{ what: "Do it again", done: false }] }));
    expect(screen.getByRole("combobox", { name: "Review: no date" })).toBeInTheDocument();
    choose("none");
    expect(patchField).toHaveBeenLastCalledWith("data.review", { what: "Do it again", due: null }, 0);
  });

  it("any other day is picked in its place, and the focus stays with it", async () => {
    render(page({}));
    choose("pick");
    const day = screen.getByLabelText("Review");
    expect(day).toHaveFocus();
    fireEvent.keyDown(day, { key: "Escape" });
    expect(screen.getByRole("combobox", { name: "Review" })).toHaveFocus();
    choose("pick");
    fireEvent.change(screen.getByLabelText("Review"), { target: { value: "2026-12-20" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Set" })));
    expect(patchField).toHaveBeenLastCalledWith(
      "data.review",
      { what: "Do it again", due: "2026-12-20" },
      undefined,
    );
    expect(screen.getByRole("combobox", { name: "Review: Dec 20" })).toHaveFocus();
  });
});

describe("the practice rating", () => {
  const starsOf = (name: string) => {
    const row = screen.getByRole("link", { name }).closest("li");
    return within(row as HTMLElement).getByRole("slider", { name: "Known" });
  };

  it("is set by a star or a key, and taken away by the last star again", async () => {
    render(<View />);
    const stars = starsOf("Trie");
    expect(stars).toHaveAttribute("aria-valuetext", "4 out of 5");
    fireEvent.click(stars.querySelector("[data-star='2']") as Element);
    await waitFor(() => expect(patchField).toHaveBeenLastCalledWith(records[1], "data.known", 2));
    expect(stars).toHaveAttribute("aria-valuetext", "2 out of 5");
    fireEvent.click(stars.querySelector("[data-star='2']") as Element);
    await waitFor(() => expect(patchField).toHaveBeenLastCalledWith(records[1], "data.known", null));
    fireEvent.keyDown(stars, { key: "5" });
    await waitFor(() => expect(patchField).toHaveBeenLastCalledWith(records[1], "data.known", 5));
  });

  it("goes back when it could not be saved, and says why", async () => {
    const notify = vi.fn();
    patchField.mockResolvedValueOnce({ ok: false, message: "Not saved." });
    render(
      <ViewHostContext.Provider value={{ Markdown: ({ value }) => value, words: String, notify }}>
        <View />
      </ViewHostContext.Provider>,
    );
    fireEvent.keyDown(starsOf("Atoi"), { key: "ArrowRight" });
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Not saved."));
    expect(starsOf("Atoi")).toHaveAttribute("aria-valuetext", "Not rated");
  });

  it("is on the page of a note that has none yet, and a side on top leaves one column", () => {
    render(
      <DetailPageRenderer
        data={record("Atoi", { words: "Text", slips: ["Overflow"] })}
        config={{
          header: { title: "data.title" },
          strip: [known],
          main: [{ type: "markdown", field: "data.words" }],
          sidebar: [{ type: "list", title: "Slips", field: "data.slips" }],
          sidebar_position: "top",
        }}
        patchField={patchField}
        now={new Date()}
        timeZone="UTC"
      />,
    );
    expect(screen.getByRole("slider", { name: "Known" })).toHaveAttribute("aria-valuetext", "Not rated");
    const band = screen.getByRole("complementary", { name: "At a glance" });
    expect(band).toHaveTextContent("Overflow");
    expect(band.compareDocumentPosition(screen.getByText("Text"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("a page of words", () => {
  const names = ["Why", "How", "Who", "Cost"];
  const page = (data: Record<string, unknown>) =>
    render(
      <DetailPageRenderer
        data={record("Ferry", data)}
        config={{
          header: { title: "data.title" },
          main: [
            { type: "markdown", field: "data.intro" },
            ...names.map((title) => ({ type: "markdown" as const, title, field: `data.${title}` })),
          ],
          sidebar: [{ type: "list", title: "Questions", field: "data.questions" }],
        }}
        now={new Date()}
        timeZone="UTC"
      />,
    );
  const long = Object.fromEntries(names.map((n) => [n, "word ".repeat(100)]));

  it("lists the headings of a long one beside it, and goes to the one pressed", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    page({ intro: "First", ...long });
    const outline = within(screen.getByRole("navigation", { name: "On this page" }));
    expect(outline.getAllByRole("button").map((b) => b.textContent)).toEqual(names);
    fireEvent.click(outline.getByRole("button", { name: "Who" }));
    expect(screen.getByRole("heading", { name: "Who" })).toHaveFocus();
    expect(scroll.mock.contexts).toEqual([screen.getByRole("heading", { name: "Who" })]);
  });

  it("has no list of headings, nor an empty column, when it is short", () => {
    page({ ...Object.fromEntries(names.map((n) => [n, "A word."])) });
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});

describe("a table", () => {
  const table: CollectionSpec = {
    cards: {
      header: {
        title: "data.title",
        subtitle: "data.company",
        right: [{ type: "toggle", field: "data.liked", label: "Favorite", icon: "star" }],
      },
      body: [],
    },
    table: {
      columns: [
        { field: "data.gain", label: "Gain", renderer: "number", unit: "%" },
        { field: "data.flags", label: "Take care" },
      ],
    },
    browse: {
      filters: [],
      sorts: [
        { field: "data.gain", label: "Gain", by: "number", high_first: true },
        { field: "data.kind", label: "Kind", by: "value" },
      ],
    },
  };
  const stocks = [
    record("AAA", { company: "Alpha", gain: 4, kind: "slow", flags: ["a", "b", "c", "d", "e"] }),
    record("BBB", { gain: 12.5, kind: "fast" }),
    record("CCC", { kind: "slow" }),
    record("DDD", { gain: 10, kind: "fast" }),
  ];
  it("opens with the highest first and those without a value last", () => {
    render(<View records={stocks} config={table} />);
    expect(listed()).toEqual(["BBB", "DDD", "AAA", "CCC"]);
    const row = screen.getByRole("rowheader", { name: /AAA/ }).closest("tr") as HTMLElement;
    expect(row).toHaveTextContent("Alpha");
    expect(row).toHaveTextContent("a, b, c and 2 more");
  });

  it("is ordered from its headings, and turned round by a second click", () => {
    const onBrowse = vi.fn();
    render(<View records={stocks} config={table} onBrowse={onBrowse} />);
    const heading = screen.getByRole("columnheader", { name: "Gain" });
    expect(heading).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(within(heading).getByRole("button"));
    expect(heading).toHaveAttribute("aria-sort", "ascending");
    expect(listed()).toEqual(["AAA", "DDD", "BBB", "CCC"]);
    expect(onBrowse).toHaveBeenLastCalledWith(expect.objectContaining({ reverse: true }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(listed()).toEqual(["AAA", "BBB", "CCC", "DDD"]);
    expect(within(screen.getByRole("columnheader", { name: "Take care" })).queryByRole("button")).toBeNull();
  });

  it("lets a note be made a favorite from its line", () => {
    patchField.mockClear();
    render(<View records={stocks} config={table} />);
    const row = screen.getByRole("link", { name: "AAA" }).closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Favorite" }));
    expect(patchField).toHaveBeenCalledWith(stocks[0], "data.liked", true);
  });

  it("moves its lines to another order instead of drawing them anew", () => {
    render(<View records={stocks} config={table} />);
    const line = screen.getByRole("link", { name: "AAA" }).closest("tr");
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "" } });
    expect(screen.getByRole("link", { name: "AAA" }).closest("tr")).toBe(line);
    fireEvent.click(screen.getByRole("button", { name: "Other way round" }));
    expect(listed()).toEqual(["DDD", "CCC", "BBB", "AAA"]);
  });

  it("says from when its figures are: once, or in each line when they differ", () => {
    const date = { field: "data.day", label: "Figures from", renderer: "date" } as const;
    const config = { ...table, table: { columns: table.table?.columns ?? [], date } };
    const dated = (a: string, b: string) => [record("AAA", { gain: 1, day: a }), record("BBB", { day: b })];
    const { rerender } = render(<View records={dated("2026-12-23", "2026-12-23")} config={config} />);
    expect(screen.getAllByText(/Figures from Dec 23, 2026/)).toHaveLength(1);
    rerender(<View records={dated("2026-12-23", "2026-12-24")} config={config} />);
    expect(screen.getAllByText(/Figures from Dec/)).toHaveLength(2);
  });

  it("leaves out a column no note fills, and ordering by it, until one does", () => {
    const pe = { field: "data.pe", label: "P/E", note: ["earned ", { field: "data.eps", label: "Earned" }] };
    const config: CollectionSpec = {
      ...table,
      table: { columns: [pe, ...(table.table?.columns ?? [])] },
      browse: { filters: [{ field: "data.kind", label: "Kind" }], sorts: table.browse?.sorts ?? [] },
    };
    const headings = () => [...document.querySelectorAll("thead th")].map((h) => h.textContent);
    const orders = () => within(screen.getByLabelText("Sort by")).getAllByRole("option");
    const { rerender } = render(
      <View
        records={[record("AAA", { kind: "slow", flags: [] }), record("BBB", { kind: "" })]}
        config={config}
      />,
    );
    expect(headings()).toEqual(["Name"]);
    expect(orders().map((o) => o.textContent)).toEqual(["Kind", "Name"]);
    // The line under a figure is enough: a loss has no P/E.
    const loss = record("AAA", { kind: "slow", eps: -2 });
    const sold = record("BBB", { kind: "fast", gain: 0 });
    rerender(<View records={[loss, sold]} config={config} />);
    expect(headings()).toEqual(["Name", "P/E", "Gain"]);
    expect(listed()).toEqual(["BBB", "AAA"]);
    // What is chosen above takes no column away.
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "slow" } });
    expect(listed()).toEqual(["AAA"]);
    expect(headings()).toEqual(["Name", "P/E", "Gain"]);
  });

  it("keeps the chosen order while no note has a value for it, though narrowed in between", () => {
    let kept: BrowseState | undefined;
    const onBrowse = (state: BrowseState) => {
      kept = state;
    };
    const config: CollectionSpec = {
      ...table,
      browse: { filters: [{ field: "data.kind", label: "Kind" }], sorts: table.browse?.sorts ?? [] },
    };
    const without = stocks.map((r) => record(r.id, { kind: "slow" }));
    const { rerender } = render(<View records={stocks} config={config} onBrowse={onBrowse} />);
    fireEvent.click(within(screen.getByRole("columnheader", { name: "Gain" })).getByRole("button"));
    rerender(<View records={without} config={config} onBrowse={onBrowse} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "slow" } });
    expect(kept).toMatchObject({ sort: "data.gain", reverse: true });
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    rerender(<View records={stocks} config={config} onBrowse={onBrowse} />);
    expect(listed()).toEqual(["AAA", "DDD", "BBB", "CCC"]);
  });

  it("draws only the line that changed, also with a column left out and a config made anew", () => {
    const detailHref = vi.fn((r: { id: string }) => `#${r.id}`);
    const actions = { detailHref, patchField };
    const now = new Date("2026-12-06T12:00:00Z");
    const some = stocks.map((r) => record(r.id, { gain: r.data.gain, kind: "slow" }));
    const { rerender } = render(<View records={some} config={{ ...table }} actions={actions} now={now} />);
    detailHref.mockClear();
    const next = some.map((r) => (r.id === "BBB" ? record("BBB", { gain: 11, kind: "slow" }) : r));
    rerender(<View records={next} config={{ ...table }} actions={actions} now={now} />);
    expect(new Set(detailHref.mock.calls.map(([r]) => r.id))).toEqual(new Set(["BBB"]));
  });

  it("without anything to choose is only the rows", () => {
    const { browse: _, ...plain } = table;
    render(<View records={stocks} config={plain} />);
    expect(listed()).toEqual(["AAA", "BBB", "CCC", "DDD"]);
    expect(within(screen.getAllByRole("columnheader")[0] as HTMLElement).queryByRole("button")).toBeNull();
  });
});

const facts: CollectionSpec = {
  cards: {
    header: { title: "data.title" },
    body: [
      {
        type: "facts",
        items: [
          { field: "data.level", label: "Level" },
          { field: "data.number", label: "Number" },
        ],
      },
    ],
  },
};
const said = vi.fn();
function Displayed() {
  const [look, setLook] = useState<Look>(PLAIN_LOOK);
  const change = (next: Look) => {
    said(next);
    setLook(next);
  };
  return (
    <>
      <LookMenu config={facts} look={look} records={records} onChange={change} />
      <View config={facts} look={look} />
    </>
  );
}

describe("Display", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("changes the notes behind it and stays open, and goes back to how it was", () => {
    const { container } = render(<Displayed />);
    press("Display");
    press("Small");
    expect(said).toHaveBeenLastCalledWith({ size: "small", hidden: [] });
    fireEvent.click(screen.getByRole("checkbox", { name: "Number" }));
    expect(container.querySelector("[data-record-id=Trie]")).not.toHaveTextContent("208");
    press("List");
    press("Compact");
    expect(container.querySelector("[data-compact]")).not.toBeNull();
    press("Back to how it was");
    expect(said).toHaveBeenLastCalledWith(PLAIN_LOOK);
    expect(container.querySelector("[data-record-id=Trie]")).toHaveTextContent("208");
    expect(screen.getByRole("dialog", { name: "Display" })).toHaveFocus();
  });

  it("offers only what changes something for these notes", () => {
    const { header, body } = facts.cards;
    const people: CollectionSpec = {
      cards: { header: { ...header, subtitle: "data.role" }, body },
      sections: { groups: [], rest: { title: "Everyone", letters: true } },
    };
    const names = (records: ViewRecord[]) => {
      render(<LookMenu config={people} look={PLAIN_LOOK} records={records} onChange={() => undefined} />);
      press("Display");
      const found = screen.getAllByRole("checkbox").map((box) => box.closest("label")?.textContent);
      cleanup();
      return found;
    };
    const vp = record("Ann", { role: "VP", level: "easy" });
    // A row has the line under the name or, without one, its facts.
    expect(names([vp])).toEqual(["Line under the name"]);
    expect(names([vp, record("Mum", { level: "easy" })])).toEqual(["Line under the name", "Level"]);
  });

  it("as a list the notes keep the order they were given in", () => {
    render(<View config={facts} look={{ layout: "list", hidden: [] }} />);
    expect(listed()).toEqual(["Atoi", "Trie", "Two Sum"]);
    cleanup();
    render(<View config={facts} records={[...records].reverse()} look={{ layout: "list", hidden: [] }} />);
    expect(listed()).toEqual(["Two Sum", "Trie", "Atoi"]);
  });

  it("offers what the app around it has for these notes, and closes for it", () => {
    const open = vi.fn();
    const others = [{ name: "Table", open }];
    render(<LookMenu config={facts} look={PLAIN_LOOK} records={records} onChange={said} others={others} />);
    press("Display");
    press("Table");
    expect(open).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape, with the button in focus again, and on a press elsewhere", () => {
    render(<Displayed />);
    press("Display");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Display" })).toHaveFocus();
    press("Display");
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the days of a recipe", () => {
  const spec = {
    type: "days",
    plan: { field: "data.planned", label: "Planned", what: "Cook it" },
    log: { field: "data.cooked", label: "Cooked" },
  } as const;
  const draw = (data: Record<string, unknown>) => {
    const patch = vi.fn().mockResolvedValue({ ok: true });
    render(
      <DetailPageRenderer
        data={record("Pho", data)}
        config={{ header: { title: "data.title" }, strip: [spec], main: [] }}
        patchField={patch}
        now={new Date("2026-12-06T12:00:00Z")}
        timeZone="UTC"
      />,
    );
    return patch;
  };
  const cooked = () => screen.getByRole("button", { name: "Cooked today" });

  it("notes today in one press, once, and ticks what was planned for it", async () => {
    const patch = draw({
      planned: [
        { what: "Buy tamarind", done: false, due: "2026-12-04" },
        { what: "Cook it", done: false, due: "2026-12-05" },
      ],
    });
    // The button is for the plan, not for another thing to do.
    expect(screen.getByRole("combobox", { name: "Planned: was due yesterday" })).toBeInTheDocument();
    fireEvent.click(cooked());
    fireEvent.click(cooked());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch.mock.calls).toEqual([
      ["data.cooked", { day: "2026-12-06", done: true }],
      ["data.planned", { what: "Cook it", done: true }, 1],
    ]);
    expect(cooked()).toHaveAttribute("aria-pressed", "true");
  });

  it("takes today back, but not when the person wrote something beside it", async () => {
    const patch = draw({ cooked: [{ date: "2026-12-06", what: "" }] });
    fireEvent.click(cooked());
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("data.cooked", { day: "2026-12-06", done: false }),
    );
    cleanup();
    const other = draw({ cooked: [{ date: "2026-12-06", what: "Too salty" }] });
    fireEvent.click(cooked());
    expect(other).not.toHaveBeenCalled();
  });

  it("opens the plan again when today is taken back", async () => {
    const patch = vi.fn().mockResolvedValue({ ok: true });
    const page = (cooked: unknown[], done: boolean) => (
      <DetailPageRenderer
        data={record("Pho", { cooked, planned: [{ what: "Cook it", done, due: "2026-12-06" }] })}
        config={{ header: { title: "data.title" }, strip: [spec], main: [] }}
        patchField={patch}
        now={new Date("2026-12-06T12:00:00Z")}
        timeZone="UTC"
      />
    );
    const { rerender } = render(page([], false));
    fireEvent.click(cooked());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    rerender(page([{ date: "2026-12-06", what: "" }], true));
    fireEvent.click(cooked());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(4));
    expect(patch).toHaveBeenLastCalledWith("data.planned", { what: "Cook it", done: false }, 0);
  });

  it("plans a day of the coming week by its name", async () => {
    const patch = draw({});
    fireEvent.change(screen.getByRole("combobox", { name: "Plan a day" }), { target: { value: "2" } });
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("data.planned", { what: "Cook it", due: "2026-12-08" }, undefined),
    );
    expect(screen.getByRole("combobox", { name: "Planned: Tuesday" })).toBeInTheDocument();
  });
});
