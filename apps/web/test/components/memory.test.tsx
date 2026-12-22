import { packJsonSchema } from "@core/domain";
import { fixtures, memoryPack } from "@core/packs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SchemaForm } from "@/components/app/schema-form";
import { CollectionRenderer } from "@/components/views/collection-renderer";
import { resolveFormSections } from "@/lib/view-utils/form-layout";
import { pendingReasonLabel } from "@/lib/view-utils/pending";
import { groupByTopic } from "@/lib/view-utils/topics";

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("missing");
  return v;
}

const records = fixtures.memory.map((data, i) => ({ id: `m${i}`, packType: "memory", data: { ...data } }));
const config = memoryPack.view.collection;

describe("Memory collection", () => {
  it("pinned memories lead; the rest follow as cards, each memory once, each with its pin", () => {
    const onAction = vi.fn();
    render(<CollectionRenderer records={records} config={config} layout="cards" actions={{ onAction }} />);
    const pinned = screen.getByRole("region", { name: /Always know/ });
    const rest = screen.getByRole("region", { name: /When it comes up/ });
    expect(within(pinned).getAllByRole("article")).toHaveLength(1);
    expect(within(rest).getAllByRole("article")).toHaveLength(1);
    expect(within(pinned).getByRole("button", { name: "Always know" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const pin = within(rest).getByRole("button", { name: "Always know" });
    expect(pin).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pin);
    expect(onAction).toHaveBeenCalledWith(
      { type: "patch_field", field: "data.always_know", toggle: true },
      expect.objectContaining({ id: "m1" }),
    );
  });

  it("with nothing pinned the group says what pinning does; with everything pinned there is no empty rest", () => {
    const { rerender } = render(
      <CollectionRenderer records={records.slice(1)} config={config} layout="cards" />,
    );
    expect(screen.getByRole("region", { name: /Always know/ })).toHaveTextContent(/Pin a memory/);
    rerender(<CollectionRenderer records={records.slice(0, 1)} config={config} layout="cards" />);
    expect(screen.queryByRole("region", { name: /When it comes up/ })).not.toBeInTheDocument();
  });
});

describe("connected records", () => {
  const sarah = { id: "s", packType: "relationships", title: "Sarah Jenkins", note: "coming too" };
  const linked = [
    { ...must(records[0]), connections: [sarah, { ...sarah, id: "a", title: "Aisha Bello", note: null }] },
    { ...must(records[1]), data: { statement: "Untagged" }, connections: [{ ...sarah, note: null }] },
    { id: "m9", packType: "memory", data: { statement: "On its own", tags: [] } },
  ];

  it("a card names them, each a link to its record", () => {
    render(<CollectionRenderer records={linked} config={config} layout="cards" />);
    const [first] = screen.getAllByRole("list", { name: "Connected" });
    expect(first).toHaveTextContent("Sarah Jenkins,Aisha Bello");
    expect(within(must(first)).getByRole("link", { name: "Sarah Jenkins" })).toHaveAttribute(
      "href",
      "/records/s",
    );
  });

  it("the table has them as a column, by name, sortable", () => {
    render(<CollectionRenderer records={linked} config={config} layout="table" />);
    const names = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.textContent);
    expect(
      within(must(screen.getAllByRole("row")[1])).getByRole("link", { name: "Sarah Jenkins" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Connected" }));
    expect(names().at(-1)).toContain("On its own");
  });

  it("topics list a memory under everything it is about, tags after, and the rest last", () => {
    render(
      <CollectionRenderer
        records={linked}
        config={config}
        layout="topics"
        pack={{ type: "memory", displayName: "Memory" }}
        packNames={{ relationships: "People", memory: "Memory" }}
      />,
    );
    const people = screen.getByRole("region", { name: "People" });
    expect(
      within(people)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["Sarah Jenkins2", "Aisha Bello1"]);
    expect(within(people).getByText("coming too")).toBeVisible();
    expect(screen.getByRole("region", { name: "Everything else" })).toHaveTextContent(
      /^Everything elseOn its own$/,
    );
    expect(screen.getAllByRole("region").at(-1)).toHaveAccessibleName("Everything else");
  });

  it("links between two memories are not topics", () => {
    const own = groupByTopic(
      [{ ...must(linked[2]), connections: [{ ...sarah, packType: "memory" }] }],
      { title_field: "data.statement", tags_field: "data.tags" },
      "memory",
    );
    expect(own.packs.size).toBe(0);
    expect(own.rest).toHaveLength(1);
  });
});

it("the form explains the pin", () => {
  const schema = packJsonSchema(memoryPack.schema) as Record<string, unknown>;
  render(
    <SchemaForm
      schema={schema}
      initialValues={{}}
      sections={resolveFormSections(schema, memoryPack.view.form)}
      hints={memoryPack.fieldHints}
      submitLabel="Save"
      onSubmit={() => {}}
    />,
  );
  expect(screen.getByLabelText(/^Memory/)).toBeRequired();
  expect(screen.getByRole("switch", { name: "Always know" })).toHaveAccessibleDescription(
    /Tell every connected assistant this/,
  );
});

it("a held addition says why it was held", () => {
  expect(pendingReasonLabel("non_additive_update", [{ before: undefined, after: "x" }])).toBe(
    "Adds to something your assistants always read.",
  );
  expect(pendingReasonLabel("non_additive_update", [{ before: "a", after: "b" }])).toBe(
    "Changes something you already had.",
  );
});
