import type { CollectionSpec } from "@core/vault/view";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CollectionView, type CollectionViewProps } from "../src/collection-view.tsx";
import { DetailPageRenderer } from "../src/detail-page-renderer.tsx";
import { ViewHostContext } from "../src/host.ts";
import type { ViewRecord } from "../src/types.ts";

const known = { type: "practice", field: "data.known", label: "Known", max: 5 } as const;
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
    filters: [
      { field: "data.level", label: "Level" },
      { field: "data.star", label: "Star", ticked: true },
    ],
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
      <ViewHostContext.Provider value={{ Markdown: ({ value }) => value, notify }}>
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
