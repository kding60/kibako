// Finishing pass: label / hint / error wiring on generated forms, and where keyboard focus goes
// when the control that had it disappears (edit mode, a pending button, a removed row).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SchemaForm } from "@/components/app/schema-form";
import { Button } from "@/components/ui/button";
import { CardRenderer } from "@/components/views/card-renderer";
import { revisionAction } from "@/lib/view-utils/revisions";

const actions = vi.hoisted(() => ({ updateRecordAction: vi.fn(), revertRevisionAction: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/actions/records", () => ({
  updateRecordAction: actions.updateRecordAction,
  archiveRecordAction: vi.fn(),
  restoreRecordAction: vi.fn(),
}));
vi.mock("@/lib/actions/history", () => ({ revertRevisionAction: actions.revertRevisionAction }));

const { EditRecordForm, markReturnFocus } = await import("@/components/app/record-edit");
const { RecordToolbar } = await import("@/components/app/record-toolbar");

const schema = {
  type: "object",
  required: ["title", "steps"],
  properties: {
    title: { type: "string", maxLength: 200, description: "What you call this dish." },
    cuisine: { type: "string", maxLength: 100 },
    servings: { type: "integer" },
    steps: { type: "array", items: { type: "string", maxLength: 2000 } },
    ingredients: {
      type: "array",
      items: { type: "object", properties: { item: { type: "string" }, quantity: { type: "number" } } },
    },
  },
};

beforeEach(() => vi.clearAllMocks());

describe("SchemaForm accessibility", () => {
  it("ties each field to its hint and marks required ones", () => {
    render(<SchemaForm schema={schema} initialValues={{}} submitLabel="Save" onSubmit={() => {}} />);
    const title = screen.getByLabelText(/Title/);
    expect(title).toHaveAttribute("aria-required", "true");
    expect(title).toHaveAttribute("name", "title");
    expect(title).toHaveAttribute("autocomplete", "off");
    expect(title).toHaveAccessibleDescription("What you call this dish.");
    expect(screen.getByLabelText(/Cuisine/)).not.toHaveAttribute("aria-required");
    expect(screen.getByLabelText(/Servings/)).toHaveAttribute("inputmode", "numeric");
  });

  it("after a rejected save: errors in field order, described on the field, focus on the first one", () => {
    const errors = [
      { path: "/steps", message: "Required field is missing (expected array)." },
      { path: "/title", message: "Required field is missing (expected string)." },
    ];
    const { rerender } = render(
      <SchemaForm schema={schema} initialValues={{}} submitLabel="Save" onSubmit={() => {}} />,
    );
    rerender(
      <SchemaForm
        schema={schema}
        initialValues={{}}
        submitLabel="Save"
        onSubmit={() => {}}
        errors={errors}
      />,
    );
    const summary = screen.getByRole("alert");
    expect([...summary.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Title: This is required.",
      "Steps: This is required.",
    ]);
    const title = screen.getByLabelText(/Title/);
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveAccessibleDescription("What you call this dish. This is required.");
    expect(title).toHaveFocus();
  });

  it("a new row takes focus; removing a row hands focus to the Add button", () => {
    render(
      <SchemaForm
        schema={schema}
        initialValues={{ steps: ["Boil"] }}
        submitLabel="Save"
        onSubmit={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    expect(screen.getByLabelText("Steps 2")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Remove Steps 2" }));
    expect(screen.getByRole("button", { name: "Add step" })).toHaveFocus();
  });

  it("warns before unloading only while there are unsaved edits", () => {
    render(
      <SchemaForm schema={schema} initialValues={{ title: "Dal" }} submitLabel="Save" onSubmit={() => {}} />,
    );
    const unload = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: "Red dal" } });
    expect(unload()).toBe(true);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: "Dal" } });
    expect(unload()).toBe(false);
  });
});

describe("focus when controls come and go", () => {
  it("a busy button looks disabled but keeps focus and ignores presses", () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick}>
        Undo
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Undo" });
    expect(button).not.toHaveAttribute("disabled");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
    act(() => button.focus());
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("the edit page starts at its heading; Cancel goes back to the record and Edit takes focus there", async () => {
    render(
      <EditRecordForm
        recordId="r1"
        packType="recipes"
        title="Red Lentil Dal"
        schema={schema}
        data={{ title: "Red Lentil Dal", steps: ["Boil"] }}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Edit Red Lentil Dal" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/records/r1"));
    // Back on the record page, the toolbar's Edit link takes focus (once).
    render(<RecordToolbar recordId="r1" title="Red Lentil Dal" status="active" latestRevision={null} />);
    expect(screen.getByRole("link", { name: "Edit" })).toHaveFocus();
  });

  it("the toolbar does not grab focus when nobody is coming back from editing", () => {
    markReturnFocus("other");
    render(<RecordToolbar recordId="r1" title="Red Lentil Dal" status="active" latestRevision={null} />);
    expect(screen.getByRole("link", { name: "Edit" })).not.toHaveFocus();
    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/records/r1/edit");
  });
});

describe("small contracts", () => {
  it("card titles are h2 in a grid and h3 under a board column", () => {
    const config = { type: "card" as const, header: { title: "data.name" }, body: [] };
    const data = { id: "1", packType: "relationships", data: { name: "Mum" } };
    const { unmount } = render(<CardRenderer data={data} config={config} />);
    expect(screen.getByRole("heading", { level: 2, name: "Mum" })).toBeInTheDocument();
    unmount();
    render(<CardRenderer data={data} config={config} titleAs="h3" />);
    expect(screen.getByRole("heading", { level: 3, name: "Mum" })).toBeInTheDocument();
  });

  it("revisionAction says what a revision did, without who", () => {
    expect(revisionAction({ operation: "update", changedFields: ["birthday", "last_contact_date"] })).toBe(
      "updated birthday, last contact date",
    );
    expect(revisionAction({ operation: "create", changedFields: [] })).toBe("added this record");
  });
});
