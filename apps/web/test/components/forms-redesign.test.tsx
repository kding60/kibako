// Forms redesign (2026-12-07): sections from the pack's form layout, the quick New form, errors in
// folded sections, discard prompts, the leave guard, pasted steps.

import { packJsonSchema } from "@core/domain";
import { recipesPack, relationshipsPack, shelfPack } from "@core/packs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SchemaForm } from "@/components/app/schema-form";
import {
  editListHref,
  hasContent,
  OTHER_SECTION_ID,
  pruneEmpty,
  resolveFormSections,
} from "@/lib/view-utils/form-layout";
import { splitPastedLines } from "@/lib/view-utils/schema-form";

const actions = vi.hoisted(() => ({ createRecordAction: vi.fn(), updateRecordAction: vi.fn() }));
const pendingActions = vi.hoisted(() => ({ approvePendingAction: vi.fn(), rejectPendingAction: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/actions/records", () => actions);
vi.mock("@/lib/actions/pending", () => pendingActions);

const { NewRecordSheet } = await import("@/components/app/new-record-sheet");
const { EditRecordForm } = await import("@/components/app/record-edit");
const { InboxItemActions } = await import("@/components/app/suggestions-item");

const recipeSchema = packJsonSchema(recipesPack.schema) as Record<string, unknown>;
const recipeSections = resolveFormSections(recipeSchema, recipesPack.view.form);
const personSchema = packJsonSchema(relationshipsPack.schema) as Record<string, unknown>;
const personSections = resolveFormSections(personSchema, relationshipsPack.view.form);

beforeEach(() => vi.clearAllMocks());

describe("resolveFormSections", () => {
  it("follows the pack layout and puts unnamed fields in Other details", () => {
    expect(recipeSections.map((s) => s.id)).toEqual([
      "the-dish",
      "photo",
      "ingredients",
      "method",
      "time-and-servings",
      "nutrition",
      "your-notes",
    ]);
    const partial = resolveFormSections(recipeSchema, {
      sections: [
        { title: "Basics", fields: ["data.title", "data.ingredients", "data.instructions", "data.gone"] },
      ],
    });
    expect(partial[0]?.fields).toEqual(["title", "ingredients", "instructions"]);
    expect(partial.at(-1)?.id).toBe(OTHER_SECTION_ID);
    expect(partial.at(-1)?.fields).toContain("source_url");
  });

  it("never hides a required field behind a disclosure", () => {
    const sections = resolveFormSections(recipeSchema, {
      sections: [
        { title: "Name", fields: ["data.title", "data.ingredients"], essential: true },
        { title: "Steps", fields: ["data.instructions"] },
      ],
    });
    expect(sections.find((s) => s.id === "steps")?.essential).toBe(true);
  });

  it("links a list shortcut to its section", () => {
    expect(editListHref("r1", "data.touchpoints", personSections)).toBe(
      "/records/r1/edit?section=conversations&add=%2Ftouchpoints",
    );
  });

  it("empty values are not work worth guarding", () => {
    expect(pruneEmpty({ a: "", b: [{}], c: false, d: { e: "" } })).toBeUndefined();
    expect(pruneEmpty({ a: " x ", c: true })).toEqual({ a: " x ", c: true });
    expect(hasContent([{ item: "" }])).toBe(false);
  });

  it("splits a pasted method into steps", () => {
    expect(splitPastedLines("1. Soak.\n2) Fry.\n\n- Toss.\nServe")).toEqual([
      "Soak.",
      "Fry.",
      "Toss.",
      "Serve",
    ]);
  });
});

describe("quick form (New sheet)", () => {
  const renderQuick = (onSubmit = vi.fn()) =>
    render(
      <SchemaForm
        schema={recipeSchema}
        sections={recipeSections}
        variant="quick"
        headingLevel={3}
        initialValues={{}}
        submitLabel="Add recipe"
        onSubmit={onSubmit}
      />,
    );

  it("shows the essentials and names the rest as closed disclosures", () => {
    renderQuick();
    expect(screen.getByRole("heading", { level: 3, name: "The dish" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Title/)).toBeInTheDocument();
    // Required lists start with an empty row to type into.
    expect(screen.getByLabelText("Instructions 1")).toBeInTheDocument();
    const more = screen.getByRole("button", { name: /Time and servings/ });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveTextContent("Servings, prep time (min), cook time (min)");
    expect(screen.queryByLabelText(/^Servings/)).not.toBeInTheDocument();
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText(/^Servings/)).toBeInTheDocument();
  });

  it("pasting several lines into an empty step makes one step per line", () => {
    renderQuick();
    const step = screen.getByLabelText("Instructions 1");
    fireEvent.paste(step, { clipboardData: { getData: () => "1. Soak.\n2. Fry." } });
    expect(screen.getByLabelText("Instructions 1")).toHaveValue("Soak.");
    expect(screen.getByLabelText("Instructions 2")).toHaveValue("Fry.");
  });

  it("an error in a closed section opens it and focuses the field; the summary links to it", () => {
    const { rerender } = renderQuick();
    const errors = [{ path: "/source_url", message: "Use an http:// or https:// URL" }];
    rerender(
      <SchemaForm
        schema={recipeSchema}
        sections={recipeSections}
        variant="quick"
        headingLevel={3}
        initialValues={{}}
        submitLabel="Add recipe"
        onSubmit={vi.fn()}
        errors={errors}
      />,
    );
    const url = screen.getByLabelText(/^Source URL/);
    expect(url).toHaveFocus();
    expect(url).toHaveAttribute("aria-invalid", "true");
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.click(screen.getByRole("button", { name: "Source URL" }));
    expect(url).toHaveFocus();
  });
});

describe("full form (edit page)", () => {
  const sarah = { name: "Sarah", touchpoints: [], emails: [] };

  it("folds an empty collapsed section, lists sections in an index, and says where problems are", () => {
    render(
      <SchemaForm
        schema={personSchema}
        sections={personSections}
        index
        initialValues={sarah}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
        errors={[{ path: "/emails/0", message: "Invalid email address" }]}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Sections of this form" });
    expect(nav).toHaveTextContent("How to reach them1 to fix");
    // Folded while empty, but open because it holds a problem.
    expect(screen.getByRole("button", { name: /How to reach them/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("heading", { level: 2, name: "Who they are" })).toBeInTheDocument();
  });

  it("a section edit shows only that section", () => {
    render(
      <SchemaForm
        schema={personSchema}
        sections={personSections}
        only="conversations"
        index
        initialValues={sarah}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Add conversation" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("Cancel with changes asks first; Keep editing stays, Discard goes back", async () => {
    render(
      <EditRecordForm
        recordId="r1"
        packType="relationships"
        title="Sarah"
        schema={personSchema}
        sections={personSections}
        data={sarah}
      />,
    );
    fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: "Globex" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Discard your changes?");
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(router.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/records/r1"));
  });

  it("an in-app link while there are changes asks before leaving", async () => {
    render(
      <>
        <a href="/suggestions">Inbox</a>
        <EditRecordForm
          recordId="r1"
          packType="relationships"
          title="Sarah"
          schema={personSchema}
          sections={personSections}
          data={sarah}
        />
      </>,
    );
    fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: "Globex" } });
    fireEvent.click(screen.getByRole("link", { name: "Inbox" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/suggestions"));
  });

  it("saving untouched sends nothing (no revision) and goes back", async () => {
    render(
      <EditRecordForm
        recordId="r1"
        packType="relationships"
        title="Sarah"
        schema={personSchema}
        data={sarah}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/records/r1"));
    expect(actions.updateRecordAction).not.toHaveBeenCalled();
  });
});

describe("New sheet", () => {
  it("closing with something typed asks; with nothing typed it just closes", async () => {
    render(
      <NewRecordSheet
        packType="relationships"
        packName="Relationships"
        noun="person"
        schema={personSchema}
        sections={personSections}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "New person" }));
    expect(await screen.findByRole("heading", { name: "New person" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "New person" })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "New person" }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: "Ada" } });
    // Esc goes through the same guard as Cancel, the backdrop and ×.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(await screen.findByText("Discard this new person?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByText("Discard this new person?")).not.toBeInTheDocument());
    expect(screen.getByLabelText(/^Name/)).toHaveValue("Ada");
  });
});

describe("the recipe photo in forms (uploads, spec 07; hidden before 2026-12-08)", () => {
  const photo = {
    src: "/media/0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21",
    alt: "Pad thai with lime",
    credit: {
      author: "Jane Doe",
      license: "CC BY 2.0",
      source_url: "https://commons.wikimedia.org/wiki/File:X.jpg",
    },
  };
  const padThai = {
    title: "Pad Thai",
    ingredients: [{ item: "rice noodles" }],
    instructions: ["Soak the noodles."],
    tags: [],
    bookmarked: false,
    photo,
  };

  it("the photo has its own section; an override can still hide it, never a required field", () => {
    expect(recipeSections.find((s) => s.id === "photo")).toMatchObject({
      fields: ["photo"],
      essential: false,
    });
    expect(recipeSections.map((s) => s.id)).not.toContain(OTHER_SECTION_ID);
    // A required field is never hidden, whatever an override says.
    const forced = resolveFormSections(recipeSchema, {
      sections: [{ title: "Dish", fields: ["data.ingredients", "data.instructions"], essential: true }],
      hidden: ["data.title", "data.photo"],
    });
    expect(forced.flatMap((s) => s.fields)).toContain("title");
    expect(forced.flatMap((s) => s.fields)).not.toContain("photo");
  });

  it("without upload options (no media) the photo is not shown, and saving keeps it", async () => {
    // The action's real shape (it once was `{ ok, value }`, which made the post-save toast read
    // `changedFields` of undefined after the test had finished).
    actions.updateRecordAction.mockResolvedValue({
      ok: true,
      recordId: "r1",
      revisionId: "rev-2",
      changedFields: ["source_url"],
    });
    render(
      <EditRecordForm
        recordId="r1"
        packType="recipes"
        title="Pad Thai"
        schema={recipeSchema}
        sections={recipeSections}
        data={padThai}
      />,
    );
    expect(screen.queryByText(/\/media\//)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Photo" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Source URL/), {
      target: { value: "https://example.com/pad-thai" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(actions.updateRecordAction).toHaveBeenCalledTimes(1));
    expect(actions.updateRecordAction.mock.calls[0]?.[0]).toEqual({
      packType: "recipes",
      id: "r1",
      patch: { source_url: "https://example.com/pad-thai" },
    });
    // The save finishes inside the test (toast, back to the record): no work outlives it.
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/records/r1"));
  });
  // Photo-first covers (2026-12-07 round 2): "Edit & approve" in the Inbox used every schema field,
  // so a suggested change to a recipe showed the photo as text boxes (src, alt, credit).
  it("Inbox 'Edit & approve' uses the pack's layout: no photo control, and the photo is kept", async () => {
    pendingActions.approvePendingAction.mockResolvedValue({ ok: true, recordId: "r1", revisionId: "v" });
    render(
      <InboxItemActions
        item={{
          id: "pc1",
          operation: "update",
          title: "Pad Thai",
          currentData: padThai,
          proposedData: { ...padThai, tags: ["quick"] },
        }}
        schema={recipeSchema}
        sections={recipeSections}
        nextHref="/suggestions"
      >
        <p>diff</p>
      </InboxItemActions>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit & approve/ }));
    expect(screen.queryByDisplayValue(/\/media\//)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Photo/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Choose a photo/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save and approve" }));
    await waitFor(() => expect(pendingActions.approvePendingAction).toHaveBeenCalledTimes(1));
    // A merge patch against the current record: only the tags changed, so the photo is untouched.
    expect(pendingActions.approvePendingAction.mock.calls[0]?.[0]).toEqual({
      id: "pc1",
      editedData: { tags: ["quick"] },
    });
  });
});

describe("a form whose words and sections follow one field (Shelf's kind)", () => {
  const shelfSchema = packJsonSchema(shelfPack.schema) as Record<string, unknown>;
  const shelfSections = resolveFormSections(shelfSchema, shelfPack.view.form);
  const renderShelf = (initialValues: Record<string, unknown>) =>
    render(
      <SchemaForm
        schema={shelfSchema}
        sections={shelfSections}
        initialValues={initialValues}
        submitLabel="Save"
        onSubmit={vi.fn()}
      />,
    );

  it("names fields and options in the kind's words, and shows only that kind's section", () => {
    renderShelf({ title: "Piranesi", kind: "book", status: "on_the_list" });
    expect(screen.getByLabelText(/^Author/)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Want to read" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /The book/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /The game/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Kind/), { target: { value: "game" } });
    expect(screen.getByLabelText(/^Studio/)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Want to play" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /The game/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /The book/ })).not.toBeInTheDocument();
  });

  it("keeps another kind's section on show while it still holds a value, so it can be cleared", () => {
    renderShelf({ title: "Piranesi", kind: "film", series: "Old series" });
    expect(screen.getByRole("heading", { name: /The book/ })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Director/)).toBeInTheDocument();
  });
});
