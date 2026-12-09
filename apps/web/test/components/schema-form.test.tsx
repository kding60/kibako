import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SchemaForm } from "@/components/app/schema-form";
import { topLevelMergePatch } from "@/lib/view-utils/schema-form";

const schema = {
  type: "object",
  required: ["title", "ingredients"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 200 },
    cuisine: { type: "string", maxLength: 100 },
    kind: { type: "string", enum: ["main", "side_dish"] },
    servings: { type: "integer" },
    bookmarked: { type: "boolean", default: false },
    tags: { type: "array", items: { type: "string", maxLength: 50 } },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        required: ["item"],
        properties: { item: { type: "string" }, quantity: { type: "number" } },
      },
    },
    macros: { type: "object", properties: { calories: { type: "number" } } },
    personal_tweaks: { type: "string", maxLength: 20000 },
  },
};

describe("SchemaForm", () => {
  it("generates widgets from the schema and submits cleaned values", () => {
    const onSubmit = vi.fn();
    render(
      <SchemaForm
        schema={schema}
        initialValues={{
          title: "Pad Thai",
          cuisine: "thai",
          tags: ["quick"],
          ingredients: [{ item: "eggs", quantity: 2 }],
        }}
        submitLabel="Save"
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByLabelText(/Title/)).toHaveValue("Pad Thai");
    expect(screen.getByLabelText(/Kind/).tagName).toBe("SELECT");
    expect(screen.getByRole("option", { name: "Side dish" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Personal tweaks/).tagName).toBe("TEXTAREA");
    expect(screen.getByRole("switch")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Cuisine/), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/Servings/), { target: { value: "4" } });
    const tagInput = screen.getByLabelText(/Tags/);
    fireEvent.change(tagInput, { target: { value: "noodles" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: /Add ingredient/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledWith({
      title: "Pad Thai",
      servings: 4,
      tags: ["quick", "noodles"],
      ingredients: [{ item: "eggs", quantity: 2 }],
    });
  });

  it("shows server errors by JSON Pointer inline and in a summary", () => {
    render(
      <SchemaForm
        schema={schema}
        initialValues={{ title: "", ingredients: [{ item: "eggs", quantity: -1 }] }}
        submitLabel="Save"
        onSubmit={vi.fn()}
        errors={[
          { path: "/title", message: "Too small: expected string to have >=1 characters" },
          { path: "/ingredients/0/quantity", message: "Must be > 0" },
        ]}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Ingredients › 1 › Quantity")).toBeInTheDocument();
    const title = screen.getByLabelText(/Title/);
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(title.getAttribute("aria-describedby") ?? "")).toHaveTextContent(
      "Too small",
    );
    expect(screen.getByLabelText("Quantity")).toHaveAttribute("aria-invalid", "true");
  });

  it("removes rows and tags", () => {
    const onSubmit = vi.fn();
    render(
      <SchemaForm
        schema={schema}
        initialValues={{ title: "x", tags: ["a", "b"], ingredients: [{ item: "a" }, { item: "b" }] }}
        submitLabel="Save"
        onSubmit={onSubmit}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove a" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Ingredients 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledWith({ title: "x", tags: ["b"], ingredients: [{ item: "b" }] });
  });
});

describe("SchemaForm keyword fields (stored lowercase, shown capitalised)", () => {
  const initial = {
    title: "Pad Thai",
    cuisine: "thai",
    tags: ["weeknight", "quick"],
    ingredients: [{ item: "eggs", quantity: 2 }],
  };
  const setup = (keywordFields: string[] | undefined = ["cuisine", "tags"]) => {
    const onSubmit = vi.fn();
    render(
      <SchemaForm
        schema={schema}
        initialValues={initial}
        keywordFields={keywordFields}
        submitLabel="Save"
        onSubmit={onSubmit}
      />,
    );
    return onSubmit;
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("shows the cuisine and tags the way the rest of the dashboard does", () => {
    setup();
    expect(screen.getByLabelText(/Cuisine/)).toHaveValue("Thai");
    // Tag chips keep the stored text; CSS capitalises the first letter, as on every badge.
    expect(screen.getByText("weeknight").className).toContain("first-letter:uppercase");
    // Fields the pack did not declare are never re-cased.
    expect(screen.getByLabelText(/Title/)).toHaveValue("Pad Thai");
  });

  it("open and save unchanged: submits exactly the stored values (an empty patch, so no revision)", () => {
    const onSubmit = setup();
    save();
    expect(onSubmit).toHaveBeenCalledWith(initial);
    expect(topLevelMergePatch(initial, onSubmit.mock.calls[0]?.[0])).toEqual({});
  });

  it("a retyped cuisine is sent as typed (the pack lowercases it); other fields stay out of the patch", () => {
    const onSubmit = setup();
    fireEvent.change(screen.getByLabelText(/Cuisine/), { target: { value: "Lao" } });
    save();
    expect(topLevelMergePatch(initial, onSubmit.mock.calls[0]?.[0])).toEqual({ cuisine: "Lao" });
  });

  it("clearing a keyword removes it", () => {
    const onSubmit = setup();
    fireEvent.change(screen.getByLabelText(/Cuisine/), { target: { value: "" } });
    save();
    expect(topLevelMergePatch(initial, onSubmit.mock.calls[0]?.[0])).toEqual({ cuisine: null });
  });

  it("a tag typed in another casing is the same tag, not a second one", () => {
    const onSubmit = setup();
    const input = screen.getByLabelText(/Tags/);
    fireEvent.change(input, { target: { value: "Quick" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "Noodles" } });
    fireEvent.keyDown(input, { key: "Enter" });
    save();
    expect(onSubmit.mock.calls[0]?.[0].tags).toEqual(["weeknight", "quick", "Noodles"]);
  });

  it("without keywordFields nothing is re-cased (packs that do not normalise)", () => {
    setup([]);
    expect(screen.getByLabelText(/Cuisine/)).toHaveValue("thai");
  });
});

describe("SchemaForm repeatable rows on a narrow form", () => {
  const rowSchema = {
    type: "object",
    properties: {
      ingredients: {
        type: "array",
        items: {
          type: "object",
          required: ["item"],
          properties: {
            item: { type: "string", maxLength: 200 },
            quantity: { type: "number" },
            unit: { type: "string", maxLength: 30 },
            note: { type: "string", maxLength: 200 },
          },
        },
      },
      gift_ideas: {
        type: "array",
        items: {
          type: "object",
          properties: { idea: { type: "string", maxLength: 300 }, purchased: { type: "boolean" } },
        },
      },
    },
  };

  it("ingredient rows: the name has its own line, quantity / unit / note share the next one", () => {
    render(
      <SchemaForm
        schema={rowSchema}
        initialValues={{ ingredients: [{ item: "rice noodles", quantity: 200, unit: "g" }] }}
        submitLabel="Save"
        onSubmit={vi.fn()}
      />,
    );
    const item = screen.getByLabelText(/^Item/);
    const details = screen.getByLabelText("Quantity").closest("div.basis-full") as HTMLElement;
    expect(item.closest("div.basis-full")).not.toBe(details);
    // One non-wrapping line that dissolves into the single row from the @lg container up.
    expect(details.className).toContain("@lg:contents");
    expect(details.className).not.toContain("flex-wrap");
    expect(within(details).getByLabelText("Unit")).toBeInTheDocument();
    expect(within(details).getByLabelText("Note")).toBeInTheDocument();
    expect(within(details).queryByLabelText("Item")).not.toBeInTheDocument();
  });

  it("two-field rows (gift idea + purchased) stay on one line", () => {
    render(
      <SchemaForm
        schema={rowSchema}
        initialValues={{ gift_ideas: [{ idea: "Chalk bag", purchased: false }] }}
        submitLabel="Save"
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Idea").closest("div.basis-full")).toBeNull();
  });
});
