// The public demo on the client (spec 09 D10, D11): write controls stay visible and open one small
// dialog instead of running; a server READ_ONLY_DEMO refusal opens the same dialog; the banner says
// what this is and offers the two ways forward.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  archiveRecordAction: vi.fn(),
  restoreRecordAction: vi.fn(),
  patchFieldAction: vi.fn(),
  revertRevisionAction: vi.fn(),
  approveAllPendingAction: vi.fn(),
  exitDemoAction: vi.fn(),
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
vi.mock("@/lib/actions/demo", () => ({
  exitDemoAction: actions.exitDemoAction,
}));

const { DEMO_DIALOG_TITLE, DemoProvider, useDemo } = await import("@/components/app/demo");
const { REPO_URL, RUN_YOUR_OWN_PATH } = await import("@/lib/links");
const { DEMO_BANNER_TEXT, DemoBanner } = await import("@/components/app/demo-banner");
const { RecordToolbar } = await import("@/components/app/record-toolbar");
const { ApproveAllButton } = await import("@/components/app/approve-all-button");

beforeEach(() => {
  vi.clearAllMocks();
});

const dialog = () => screen.findByRole("dialog");

/** A control whose server action came back with READ_ONLY_DEMO. */
function Probe() {
  const demo = useDemo();
  return (
    <button
      type="button"
      onClick={() => demo.refused({ code: "READ_ONLY_DEMO", message: "x" }) || toast.error("raw")}
    >
      Save
    </button>
  );
}

describe("write controls in a demo session", () => {
  it("Archive stays visible and opens the demo dialog; nothing runs", async () => {
    render(
      <DemoProvider readOnly>
        <RecordToolbar recordId="r1" title="Soup" status="active" latestRevision={null} />
      </DemoProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(await dialog()).toHaveTextContent(DEMO_DIALOG_TITLE);
    expect(actions.archiveRecordAction).not.toHaveBeenCalled();
    // Run your own (the self-hosting guide) is the primary action, Keep looking closes.
    expect(screen.getByRole("link", { name: /^Run your own/ })).toHaveAttribute("href", RUN_YOUR_OWN_PATH);
    fireEvent.click(screen.getByRole("button", { name: "Keep looking" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("Edit is a link that opens the dialog instead of navigating", async () => {
    render(
      <DemoProvider readOnly>
        <RecordToolbar recordId="r1" title="Soup" status="active" latestRevision={null} />
      </DemoProvider>,
    );
    const edit = screen.getByRole("link", { name: /Edit/ });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(edit, event);
    expect(event.defaultPrevented).toBe(true);
    expect(await dialog()).toHaveTextContent(DEMO_DIALOG_TITLE);
  });

  it("Approve all prompts instead of confirming", async () => {
    render(
      <DemoProvider readOnly>
        <ApproveAllButton count={3} />
      </DemoProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve all" }));
    expect(await dialog()).toHaveTextContent(DEMO_DIALOG_TITLE);
    expect(actions.approveAllPendingAction).not.toHaveBeenCalled();
  });

  it("outside a demo the same controls work as before", async () => {
    render(
      <DemoProvider readOnly={false}>
        <RecordToolbar recordId="r1" title="Soup" status="active" latestRevision={null} />
      </DemoProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(await dialog()).toHaveTextContent("Archive Soup?");
  });

  it("a server READ_ONLY_DEMO refusal opens the same dialog, never a raw error", async () => {
    render(
      <DemoProvider readOnly={false}>
        <Probe />
      </DemoProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await dialog()).toHaveTextContent(DEMO_DIALOG_TITLE);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("DemoBanner", () => {
  it("says what this is and offers Run your own, Exit demo and the source", () => {
    render(<DemoBanner />);
    const banner = screen.getByRole("region", { name: "Demo" });
    expect(banner).toHaveTextContent(DEMO_BANNER_TEXT);
    expect(screen.getByRole("link", { name: /^Run your own/ })).toHaveAttribute("href", RUN_YOUR_OWN_PATH);
    expect(screen.getByRole("link", { name: /^Kibako on GitHub/ })).toHaveAttribute("href", REPO_URL);
    expect(screen.getByRole("button", { name: "Exit demo" })).toHaveAttribute("type", "submit");
  });
});
