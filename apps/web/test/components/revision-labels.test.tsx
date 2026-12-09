import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Provenance } from "@/components/app/provenance";
import {
  actorLabel,
  approvalOf,
  offersRevertToBefore,
  operationPhrase,
  revisionSummary,
} from "@/lib/view-utils/revisions";

const now = new Date("2026-12-06T12:00:00.000Z");
const twoHoursAgo = new Date("2026-12-06T10:00:00.000Z");

describe("revision attribution labels (E2E review)", () => {
  it("direct writes: You / the client name", () => {
    expect(actorLabel({ actor: "user", actorDetail: "dashboard" })).toBe("You");
    expect(actorLabel({ actor: "agent", actorDetail: "Claude Code", approvedVia: null })).toBe("Claude Code");
  });

  it("dashboard approvals say 'approved by you'", () => {
    expect(actorLabel({ actor: "agent", actorDetail: "Claude Code", approvedVia: "dashboard" })).toBe(
      "Claude Code · approved by you",
    );
  });

  it("chat approvals say 'Approved in chat (<client>)' — from approvedVia or the legacy ' via:app' suffix", () => {
    expect(actorLabel({ actor: "agent", actorDetail: "Claude via:app", approvedVia: "chat" })).toBe(
      "Approved in chat (Claude)",
    );
    expect(approvalOf({ actor: "agent", actorDetail: "Claude via:app" })).toBe("chat");
    expect(actorLabel({ actor: "agent", actorDetail: "Claude via:app" })).toBe("Approved in chat (Claude)");
  });

  it("reverts say what they undid; a revert of a revert is a redo", () => {
    expect(operationPhrase({ operation: "update" })).toBe("updated");
    expect(
      operationPhrase(
        { operation: "revert", reverted: { id: "r1", operation: "update", createdAt: twoHoursAgo } },
        now,
      ),
    ).toBe("undid the update from 2 hours ago");
    expect(
      operationPhrase(
        { operation: "revert", reverted: { id: "r2", operation: "revert", createdAt: twoHoursAgo } },
        now,
      ),
    ).toBe("redid the change undone 2 hours ago");
    expect(operationPhrase({ operation: "revert" })).toBe("undid a change to");
  });

  it("revisionSummary combines both (record page toolbar)", () => {
    expect(
      revisionSummary({
        operation: "create",
        actor: "agent",
        actorDetail: "Claude Code",
        changedFields: ["title"],
        approvedVia: "dashboard",
      }),
    ).toBe("Claude Code · approved by you added this record");
    expect(
      revisionSummary(
        {
          operation: "revert",
          actor: "user",
          actorDetail: "dashboard",
          changedFields: ["notes"],
          reverted: { id: "r1", operation: "update", createdAt: twoHoursAgo },
        },
        now,
      ),
    ).toBe("You undid the update from 2 hours ago");
  });

  it("Provenance renders the approval wording", () => {
    render(<Provenance actor="agent" detail="Claude via:app" approvedVia="chat" />);
    expect(screen.getByText("Approved in chat (Claude)")).toBeTruthy();
  });
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const updateUserSettingsAction = vi.fn(async (input: { allowChatApprovals: boolean }) => ({
  ok: true as const,
  ...input,
}));
vi.mock("@/lib/actions/settings", () => ({ updateUserSettingsAction }));

describe("ChatApprovalsSetting", () => {
  it("is a labelled switch with a risk note; toggling calls the action", async () => {
    const { ChatApprovalsSetting } = await import("@/components/app/chat-approvals-setting");
    render(<ChatApprovalsSetting enabled={false} />);
    const toggle = screen.getByRole("switch", { name: "Allow approving suggestions from chat" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/cannot tell your click from the assistant/)).toBeTruthy();
    fireEvent.click(toggle);
    await waitFor(() => expect(updateUserSettingsAction).toHaveBeenCalledWith({ allowChatApprovals: true }));
  });
});

describe("history: which revisions offer 'Revert to before this'", () => {
  it("every kind of change except the one that created the record (nothing came before it)", () => {
    expect(offersRevertToBefore({ operation: "create" })).toBe(false);
    for (const operation of ["update", "archive", "restore", "revert"] as const) {
      expect(offersRevertToBefore({ operation })).toBe(true);
    }
  });
});
