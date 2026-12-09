// A save whose reply arrives after the form unmounted runs no follow-up (toast, navigation, state).

import { packJsonSchema } from "@core/domain";
import { recipesPack } from "@core/packs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { resolveFormSections } from "@/lib/view-utils/form-layout";

const actions = vi.hoisted(() => ({ updateRecordAction: vi.fn(), createRecordAction: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/actions/records", () => actions);

const { EditRecordForm } = await import("@/components/app/record-edit");
const schema = packJsonSchema(recipesPack.schema) as Record<string, unknown>;
const sections = resolveFormSections(schema, recipesPack.view.form);

describe("async follow-up after unmount", () => {
  it("the edit form ignores a save reply that arrives after it unmounted", async () => {
    let reply: (v: unknown) => void = () => {};
    actions.updateRecordAction.mockReturnValue(new Promise((r) => (reply = r)));
    const { unmount } = render(
      <EditRecordForm
        recordId="r1"
        packType="recipes"
        title="Dal"
        schema={schema}
        sections={sections}
        data={{ title: "Dal", ingredients: [{ item: "lentils" }], instructions: ["Simmer."] }}
      />,
    );
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Red Lentil Dal" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() => expect(actions.updateRecordAction).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => reply({ ok: true, recordId: "r1", revisionId: "v2", changedFields: ["title"] }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
