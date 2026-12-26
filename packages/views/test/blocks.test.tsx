import type { DetailBlock, SignalRule } from "@core/vault/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChecklistBlock } from "../src/blocks/checklist.tsx";
import { BlockRenderer, blockHasContent } from "../src/blocks/index.tsx";
import { KeyValueBlock } from "../src/blocks/key-value.tsx";
import { ListBlock } from "../src/blocks/list.tsx";
import { MarkdownBlock } from "../src/blocks/markdown.tsx";
import { NumberedStepsBlock } from "../src/blocks/numbered-steps.tsx";
import { SignalsBlock } from "../src/blocks/signals.tsx";
import { StatRowBlock } from "../src/blocks/stat-row.tsx";
import { TagListBlock } from "../src/blocks/tag-list.tsx";
import { TimelineBlock, timelineEntries } from "../src/blocks/timeline.tsx";
import { ViewHostContext } from "../src/host.ts";

const now = new Date("2026-12-06T12:00:00Z");
const today = { now, timeZone: "UTC" };

describe("key_value", () => {
  const block = {
    title: "Details",
    fields: [
      { field: "data.company", label: "Company" },
      { field: "data.birthday", label: "Birthday", renderer: "date" as const },
      { field: "data.missing_thing", label: "Missing thing" },
    ],
  };
  it("renders label/value pairs with renderers and leaves out fields the record does not hold", () => {
    render(<KeyValueBlock block={block} data={{ company: "Acme", birthday: "1988-04-12" }} />);
    expect(screen.getByText("Company").nextSibling).toHaveTextContent("Acme");
    expect(screen.getByText("Birthday").nextSibling).toHaveTextContent("Apr 12, 1988");
    expect(screen.queryByText("Missing thing")).not.toBeInTheDocument();
    expect(screen.queryByText("—")).not.toBeInTheDocument();
  });
  it("renders nothing at all when no field has a value", () => {
    const { container } = render(
      <KeyValueBlock block={{ ...block, title: "Facts" }} data={{ company: " " }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("stat_row", () => {
  it("shows numeric stats with units and drops missing ones", () => {
    render(
      <StatRowBlock
        block={{
          stats: [
            { label: "Calories", field: "data.macros.calories", unit: "kcal" },
            { label: "Fat", field: "data.macros.fat_g", unit: "g" },
          ],
        }}
        data={{ macros: { calories: 610 } }}
      />,
    );
    expect(screen.getByText("Calories").parentElement).toHaveTextContent("610 kcal");
    expect(screen.queryByText("Fat")).not.toBeInTheDocument();
  });
  it("shows a rating stat as stars", () => {
    render(
      <StatRowBlock
        block={{ stats: [{ label: "Your rating", field: "data.rating", renderer: "rating" }] }}
        data={{ rating: 4 }}
      />,
    );
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument();
    expect(screen.getByText("Your rating")).toBeInTheDocument();
  });
  it("says what makes sense of a figure, and what is known of one that is missing", () => {
    const pace = { field: "data.pace", label: "Its own pace", unit: "%", renderer: "number" } as const;
    const times = { field: "data.times", label: "Times", renderer: "number" } as const;
    const stats = [
      {
        label: "Growth needed",
        field: "data.need",
        unit: "%",
        range: { mark: "data.pace" },
        note: [times, "× its ", pace, "% pace"],
      },
    ];
    const { rerender } = render(
      <StatRowBlock block={{ stats }} data={{ need: 7.9, pace: 9.1, times: 0.9 }} />,
    );
    const figure = () => screen.getByText("Growth needed").parentElement;
    expect(figure()).toHaveTextContent("7.9%0.9× its 9.1% pace");
    rerender(<StatRowBlock block={{ stats }} data={{ pace: -7.5 }} />);
    expect(figure()).toHaveTextContent("Its own pace -7.5%");
  });
  it("renders nothing when every stat is missing", () => {
    const { container } = render(
      <StatRowBlock block={{ stats: [{ label: "Prep", field: "data.prep" }] }} data={{}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("tag_list", () => {
  it("renders tags, nothing when empty", () => {
    render(
      <TagListBlock
        block={{ title: "Interests", field: "data.interests" }}
        data={{ interests: ["jazz", "bouldering"] }}
      />,
    );
    expect(screen.getByRole("region", { name: "Interests" })).toHaveTextContent("jazzbouldering");
    const { container } = render(
      <TagListBlock block={{ field: "data.interests" }} data={{ interests: [] }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("numbered_steps", () => {
  it("renders an ordered list in order", () => {
    render(
      <NumberedStepsBlock
        block={{ title: "Instructions", field: "data.steps" }}
        data={{ steps: ["Soak", "Fry", "Serve"] }}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["1Soak", "2Fry", "3Serve"]);
  });
});

describe("list", () => {
  it("renders a list of strings as ruled rows, skipping blank entries", () => {
    render(
      <ListBlock
        block={{ title: "Key points", field: "data.points" }}
        data={{ points: ["Ship less often.", " ", "Talk to users."] }}
      />,
    );
    const region = screen.getByRole("region", { name: "Key points" });
    expect(region.querySelectorAll("li")).toHaveLength(2);
    expect(region).toHaveTextContent("Ship less often.");
  });

  it("sets quotes as blockquotes", () => {
    const { container } = render(
      <ListBlock
        block={{ title: "Quotes", field: "data.quotes", style: "quote" }}
        data={{ quotes: ["A changelog nobody reads is a diary.", "Plain."] }}
      />,
    );
    expect(container.querySelectorAll("blockquote")).toHaveLength(2);
  });

  it("renders nothing, and counts as empty, when no item has text", () => {
    const block = { type: "list" as const, field: "data.points" };
    const { container } = render(<ListBlock block={block} data={{ points: [] }} />);
    expect(container).toBeEmptyDOMElement();
    expect(blockHasContent(block, { points: [""] })).toBe(false);
    expect(blockHasContent(block, { points: ["One"] })).toBe(true);
  });

  it("renders only the items' text (no stray source text)", () => {
    const { container } = render(
      <ListBlock block={{ title: "Key points", field: "data.p" }} data={{ p: ["One.", "Two."] }} />,
    );
    expect(container.textContent).toBe("Key pointsOne.Two.");
  });
});

describe("timeline", () => {
  const block = {
    title: "Touchpoints",
    field: "data.touchpoints",
    date_key: "date",
    title_key: "summary",
    body_key: "channel",
    icons: { call: "phone" },
  };
  it("sorts entries newest first; undated last; a date alone is enough, neither is nothing", () => {
    const entries = timelineEntries(
      [
        { date: "2025-06-14", summary: "Met" },
        { summary: "Undated" },
        { date: "2026-11-20", summary: "Lunch" },
        { date: "2026-02-03" },
        { channel: "call" },
        "garbage",
      ],
      block,
    );
    expect(entries.map((e) => e.title)).toEqual(["Lunch", "", "Met", "Undated"]);
  });
  it("renders the date and the humanized channel, never how long ago it was", () => {
    render(
      <TimelineBlock
        block={block}
        data={{ touchpoints: [{ date: "2026-11-29", summary: "Sunday call", channel: "in_person" }] }}
      />,
    );
    const time = screen.getByText("Nov 29, 2026");
    expect(time).toHaveAttribute("dateTime", "2026-11-29");
    expect(document.body).not.toHaveTextContent(/ago|since/);
    expect(screen.getByText("in person")).toBeInTheDocument();
    expect(screen.getByText("Sunday call")).toBeInTheDocument();
  });

  it("shows the channel's icon from the block's icon map, and nothing for unmapped values", () => {
    const { container } = render(
      <TimelineBlock
        block={block}
        data={{
          touchpoints: [
            { date: "2026-11-20", summary: "Called", channel: "call" },
            { date: "2026-11-10", summary: "Other", channel: "other" },
          ],
        }}
      />,
    );
    expect(container.querySelectorAll("svg.lucide-phone")).toHaveLength(1);
  });
});

describe("signals block (detail strip)", () => {
  const birthday = { when: "upcoming", field: "data.birthday", label: "Birthday {relative}" } as const;
  const task = {
    when: "open_item",
    field: "data.todo",
    label_key: "what",
    date_key: "due",
    done_key: "done",
  } as const;
  const rules: SignalRule[] = [
    { ...task, due: "overdue", label: "{value} · was due {relative}", tone: "warn" },
    { ...task, due: "undated", label: "{value}" },
    { ...birthday, within_days: 30 },
  ];
  it("shows every matching fact, at most one per field (the first rule in order)", () => {
    render(
      <SignalsBlock
        block={{ rules }}
        data={{ birthday: "--12-16", todo: [{ what: "Call", due: "2026-12-04" }, { what: "Write" }] }}
        {...today}
      />,
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Call · was due 2 days ago", "Birthday in 10 days"]);
  });
  it("renders nothing when no rule matches", () => {
    const { container } = render(<SignalsBlock block={{ rules }} data={{}} {...today} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("markdown note style", () => {
  it("sets the text in a note box under its own heading", () => {
    render(
      <MarkdownBlock
        block={{ title: "Your tweaks", field: "data.t", style: "note" }}
        data={{ t: "More lime." }}
      />,
    );
    const note = screen.getByRole("region", { name: "Your tweaks" });
    expect(note).toHaveAttribute("data-style", "note");
    expect(within(note).getByRole("heading", { name: "Your tweaks" })).toBeInTheDocument();
    expect(note).toHaveTextContent("More lime.");
  });
});

describe("checklist", () => {
  const ingredients = {
    title: "Ingredients",
    field: "data.ingredients",
    label_key: "item",
    scalable: true,
    quantity_key: "quantity",
    unit_key: "unit",
  };
  const data = {
    ingredients: [
      { item: "rice noodles", quantity: 200, unit: "g" },
      { item: "eggs", quantity: 1.5 },
      { item: "lime", note: "to serve" },
    ],
  };

  it("scales quantities 0.5×/1×/2×/4× and keeps units", () => {
    render(<ChecklistBlock {...today} block={ingredients} data={data} />);
    const qty = () => screen.getAllByTestId("checklist-quantity").map((e) => e.textContent);
    expect(qty()).toEqual(["200 g", "1½"]);
    fireEvent.click(screen.getByRole("button", { name: "½×" }));
    expect(qty()).toEqual(["100 g", "¾"]);
    fireEvent.click(screen.getByRole("button", { name: "4×" }));
    expect(qty()).toEqual(["800 g", "6"]);
    expect(screen.getByRole("button", { name: "4×" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("lime")).toBeInTheDocument();
  });

  it("ephemeral toggles without checked_key (no persistence)", () => {
    const patch = vi.fn();
    render(
      <ChecklistBlock
        {...today}
        block={{ field: "data.items", label_key: "item" }}
        data={{ items: ["one", "two"] }}
        patchField={patch}
      />,
    );
    const box = screen.getByRole("checkbox", { name: "one" });
    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(patch).not.toHaveBeenCalled();
  });

  it("checked_key toggles save the item alone, by its place in the list", async () => {
    const patch = vi.fn().mockResolvedValue({ ok: true });
    const gifts = [
      { idea: "Book", purchased: false },
      { idea: "Chalk bag", purchased: true },
    ];
    render(
      <ChecklistBlock
        {...today}
        block={{ field: "data.gift_ideas", label_key: "idea", checked_key: "purchased" }}
        data={{ gift_ideas: gifts }}
        patchField={patch}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Chalk bag" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Book" }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith("data.gift_ideas", { idea: "Book", purchased: true }, 0);
    expect(screen.getByRole("checkbox", { name: "Book" })).toBeChecked();
    // A second tick before the note is read again keeps the first.
    fireEvent.click(screen.getByRole("checkbox", { name: "Chalk bag" }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch).toHaveBeenLastCalledWith("data.gift_ideas", { idea: "Chalk bag", purchased: false }, 1);
    expect(screen.getByRole("checkbox", { name: "Book" })).toBeChecked();
  });

  it("puts the tick back and says why when saving fails", async () => {
    const patch = vi.fn().mockResolvedValue({ ok: false, message: "nope" });
    const notify = vi.fn();
    render(
      <ViewHostContext.Provider value={{ Markdown: () => null, words: String, notify }}>
        <ChecklistBlock
          {...today}
          block={{ field: "data.g", label_key: "idea", checked_key: "purchased" }}
          data={{ g: [{ idea: "Book", purchased: false }] }}
          patchField={patch}
        />
      </ViewHostContext.Provider>,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Book" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("nope"));
    expect(screen.getByRole("checkbox", { name: "Book" })).not.toBeChecked();
  });

  it("follows the note when it is edited elsewhere after a tick", async () => {
    const block = { field: "data.g", label_key: "idea", checked_key: "purchased" };
    const patchField = vi.fn().mockResolvedValue({ ok: true });
    const page = (g: unknown[]) => (
      <ChecklistBlock {...today} block={block} data={{ g }} patchField={patchField} />
    );
    const { rerender } = render(page([{ idea: "Book", purchased: false }]));
    fireEvent.click(screen.getByRole("checkbox", { name: "Book" }));
    await waitFor(() => expect(patchField).toHaveBeenCalled());
    rerender(
      page([
        { idea: "Book", purchased: false },
        { idea: "Scarf", purchased: false },
      ]),
    );
    expect(screen.getByRole("checkbox", { name: "Scarf" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Book" })).not.toBeChecked();
  });

  it("persisted toggles are read-only without patchField (static render)", () => {
    render(
      <ChecklistBlock
        {...today}
        block={{ field: "data.g", label_key: "idea", checked_key: "purchased" }}
        data={{ g: [{ idea: "Book", purchased: true }] }}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Book" })).toBeDisabled();
  });

  it("skips malformed items and renders nothing for a non-array", () => {
    render(
      <ChecklistBlock
        {...today}
        block={{ field: "data.g", label_key: "idea" }}
        data={{ g: [null, 3, {}, { idea: "ok" }] }}
      />,
    );
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    const { container } = render(
      <ChecklistBlock {...today} block={{ field: "data.g", label_key: "item" }} data={{ g: "nope" }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("BlockRenderer missing-field resilience", () => {
  const blocks: DetailBlock[] = [
    { type: "key_value", fields: [{ field: "data.a", label: "A" }] },
    { type: "tag_list", field: "data.a" },
    {
      type: "checklist",
      field: "data.a",
      label_key: "x",
      checked_key: "y",
      scalable: true,
      quantity_key: "q",
    },
    { type: "numbered_steps", field: "data.a" },
    { type: "timeline", field: "data.a", date_key: "d", title_key: "t", body_key: "b", icons: {} },
    { type: "markdown", field: "data.a" },
  ];
  const datas: Record<string, unknown>[] = [
    {},
    { a: null },
    { a: 5 },
    { a: "str" },
    { a: { nested: true } },
    { a: [null, 1, "x", {}] },
  ];
  it.each(blocks)("$type never throws on missing or wrong-typed data", (block) => {
    for (const data of datas)
      expect(() => render(<BlockRenderer {...today} block={block} data={data} />)).not.toThrow();
  });
  it("key_value with no data renders nothing, like the other blocks", () => {
    const { container } = render(
      <BlockRenderer
        {...today}
        block={{ type: "key_value", fields: [{ field: "data.a", label: "A" }] }}
        data={{}}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
