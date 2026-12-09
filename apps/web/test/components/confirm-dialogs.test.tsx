// Regression tests for "the confirm dialog never opened": a dialog asked for from inside an async
// transition is a held state update, so nothing appeared and the action never ran. Each destructive
// control is driven the way a person would: click → dialog → confirm → the server action runs.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  archiveRecordAction: vi.fn(),
  restoreRecordAction: vi.fn(),
  patchFieldAction: vi.fn(),
  revertRevisionAction: vi.fn(),
  approveAllPendingAction: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/actions/records", () => ({
  archiveRecordAction: actions.archiveRecordAction,
  restoreRecordAction: actions.restoreRecordAction,
  patchFieldAction: actions.patchFieldAction,
}));
vi.mock("@/lib/actions/history", () => ({ revertRevisionAction: actions.revertRevisionAction }));
vi.mock("@/lib/actions/pending", () => ({ approveAllPendingAction: actions.approveAllPendingAction }));

const { ApproveAllButton } = await import("@/components/app/approve-all-button");
const { PackCollection } = await import("@/components/app/pack-collection");
const { RecordToolbar } = await import("@/components/app/record-toolbar");
const { RevertButton } = await import("@/components/app/revert-button");

beforeEach(() => {
  vi.clearAllMocks();
});

const dialog = () => screen.findByRole("dialog");

describe("record toolbar: Archive", () => {
  const renderToolbar = () =>
    render(<RecordToolbar recordId="r1" title="Sarah Jenkins" status="active" latestRevision={null} />);

  it("click Archive → the dialog appears → confirm → the record is archived", async () => {
    actions.archiveRecordAction.mockResolvedValue({ ok: true });
    renderToolbar();
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(await dialog()).toHaveTextContent("Archive Sarah Jenkins?");
    expect(actions.archiveRecordAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Archive", hidden: false }));
    await waitFor(() => expect(actions.archiveRecordAction).toHaveBeenCalledWith({ id: "r1" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Archived Sarah Jenkins."));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("Cancel closes the dialog and archives nothing", async () => {
    renderToolbar();
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await dialog();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(actions.archiveRecordAction).not.toHaveBeenCalled();
  });
});

describe("inbox: Approve all", () => {
  it("click → the dialog appears → confirm → every change is approved", async () => {
    actions.approveAllPendingAction.mockResolvedValue({ ok: true, approved: 3, failed: [] });
    render(<ApproveAllButton count={3} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve all" }));
    expect(await dialog()).toHaveTextContent("Approve all 3 changes?");
    expect(actions.approveAllPendingAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Approve all", hidden: false }));
    await waitFor(() => expect(actions.approveAllPendingAction).toHaveBeenCalledWith({}));
  });
});

describe("history: Revert to before this", () => {
  it("the latest change reverts straight away, without a dialog", async () => {
    actions.revertRevisionAction.mockResolvedValue({ ok: true, status: "active" });
    render(<RevertButton recordId="r1" revisionId="v2" />);
    fireEvent.click(screen.getByRole("button", { name: "Revert to before this" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reverted."));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actions.revertRevisionAction).toHaveBeenCalledWith({
      recordId: "r1",
      revisionId: "v2",
      discardNewer: false,
    });
  });

  it("an older change: the 'also undo the later changes' dialog appears → confirm → reverted with discardNewer", async () => {
    actions.revertRevisionAction
      .mockResolvedValueOnce({ ok: false, error: { code: "CONFLICT", message: "newer", newerCount: 2 } })
      .mockResolvedValueOnce({ ok: true, status: "active" });
    render(<RevertButton recordId="r1" revisionId="v1" />);
    fireEvent.click(screen.getByRole("button", { name: "Revert to before this" }));
    expect(await dialog()).toHaveTextContent("2 newer changes will be undone too");
    expect(actions.revertRevisionAction).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Revert all" }));
    await waitFor(() =>
      expect(actions.revertRevisionAction).toHaveBeenLastCalledWith({
        recordId: "r1",
        revisionId: "v1",
        discardNewer: true,
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reverted."));
  });
});

describe("collection: a view's delete action", () => {
  it("click → the dialog appears → confirm → the record is archived", async () => {
    actions.archiveRecordAction.mockResolvedValue({ ok: true });
    render(
      <PackCollection
        records={[{ id: "r1", packType: "t", title: "Sarah Jenkins", data: { name: "Sarah Jenkins" } }]}
        config={{
          default_layout: "cards",
          cards: {
            type: "card",
            header: { title: "data.name" },
            body: [],
            footer: { right: [{ type: "button", label: "Remove", action: { type: "delete" } }] },
          },
        }}
        layout="cards"
        pack={{ type: "t", displayName: "Test" }}
        now="2026-12-06T00:00:00.000Z"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(await dialog()).toHaveTextContent("Archive Sarah Jenkins?");
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(actions.archiveRecordAction).toHaveBeenCalledWith({ id: "r1" }));
  });
});
