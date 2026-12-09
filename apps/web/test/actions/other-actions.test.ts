import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser, revalidatePath, services, USER, user } from "./helpers";

vi.mock("@/lib/server/session", () => ({ requireUser: () => requireUser() }));
vi.mock("@/lib/server/container", () => ({ getServices: () => services }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

const { revertRevisionAction } = await import("@/lib/actions/history");
const { approveAllPendingAction, approvePendingAction, rejectPendingAction } = await import(
  "@/lib/actions/pending"
);
const { resetViewOverrideAction, saveViewOverrideAction } = await import("@/lib/actions/views");
const { updatePackSettingsAction, updateUserSettingsAction } = await import("@/lib/actions/settings");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("revertRevisionAction", () => {
  it("undo: reverts and returns the new revision (for redo)", async () => {
    services.history.revert.mockResolvedValue({
      ok: true,
      value: {
        recordId: "r1",
        revertedRevisionId: "rev1",
        revisionId: "rev2",
        status: "active",
        receipt: "",
        url: "",
      },
    });
    const res = await revertRevisionAction({ recordId: "r1", revisionId: "rev1" });
    expect(services.history.revert).toHaveBeenCalledWith(user.id, USER, {
      recordId: "r1",
      revisionId: "rev1",
    });
    expect(res).toEqual({ ok: true, revisionId: "rev2", revertedRevisionId: "rev1", status: "active" });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
  it("maps the stale-undo CONFLICT with newer revisions (dates serialized)", async () => {
    services.history.revert.mockResolvedValue({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "2 newer changes",
        newerCount: 2,
        newerRevisions: [
          {
            id: "rev3",
            operation: "update",
            actor: "agent",
            actorDetail: "Claude",
            changedFields: ["notes"],
            createdAt: new Date("2026-12-01T00:00:00Z"),
          },
        ],
      },
    });
    const res = await revertRevisionAction({ recordId: "r1", revisionId: "rev1" });
    expect(res).toEqual({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "2 newer changes",
        newerCount: 2,
        newerRevisions: [
          {
            id: "rev3",
            operation: "update",
            actor: "agent",
            actorDetail: "Claude",
            changedFields: ["notes"],
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("passes discardNewer and rejects bad input", async () => {
    services.history.revert.mockResolvedValue({
      ok: true,
      value: {
        recordId: "r1",
        revertedRevisionId: "rev1",
        revisionId: "rev4",
        status: "archived",
        receipt: "",
        url: "",
      },
    });
    await revertRevisionAction({ recordId: "r1", revisionId: "rev1", discardNewer: true });
    expect(services.history.revert).toHaveBeenCalledWith(user.id, USER, {
      recordId: "r1",
      revisionId: "rev1",
      discardNewer: true,
    });
    expect(await revertRevisionAction({ recordId: "" } as never)).toMatchObject({
      ok: false,
      error: { code: "BAD_INPUT" },
    });
  });
});

describe("pending actions", () => {
  const resolved = {
    pendingChangeId: "p1",
    status: "approved",
    recordId: "r1",
    revisionId: "rev1",
    receipt: "",
    url: "",
  };
  it("approve without edits", async () => {
    services.pending.approve.mockResolvedValue({ ok: true, value: resolved });
    expect(await approvePendingAction({ id: "p1" })).toEqual({
      ok: true,
      recordId: "r1",
      revisionId: "rev1",
    });
    expect(services.pending.approve).toHaveBeenCalledWith(user.id, USER, "p1", {});
    expect(revalidatePath).toHaveBeenCalled();
  });
  it("edit & approve passes editedData", async () => {
    services.pending.approve.mockResolvedValue({ ok: true, value: resolved });
    await approvePendingAction({ id: "p1", editedData: { name: "Sarah J." } });
    expect(services.pending.approve).toHaveBeenCalledWith(user.id, USER, "p1", {
      editedData: { name: "Sarah J." },
    });
  });
  it("approval VALIDATION_FAILED keeps field errors and the pending status", async () => {
    services.pending.approve.mockResolvedValue({
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        hint: "",
        errors: [{ path: "/name", code: "too_small", message: "Required" }],
        pendingStatus: "failed",
      },
    });
    const res = await approvePendingAction({ id: "p1" });
    expect(res).toEqual({
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        message: "Not saved: Required",
        fieldErrors: [{ path: "/name", message: "Required" }],
        pendingStatus: "failed",
      },
    });
  });
  it("approval CONFLICT surfaces its message", async () => {
    services.pending.approve.mockResolvedValue({
      ok: false,
      error: { code: "CONFLICT", message: "Record id is not available", pendingStatus: "pending" },
    });
    expect(await approvePendingAction({ id: "p1" })).toMatchObject({
      ok: false,
      error: { code: "CONFLICT", message: "Record id is not available", pendingStatus: "pending" },
    });
  });
  it("reject", async () => {
    services.pending.reject.mockResolvedValue({ ok: true, value: { ...resolved, status: "rejected" } });
    expect(await rejectPendingAction({ id: "p1" })).toEqual({ ok: true });
    expect(services.pending.reject).toHaveBeenCalledWith(user.id, "p1");
  });
  it("approve all summarizes results", async () => {
    services.pending.approveAll.mockResolvedValue({
      ok: true,
      value: {
        results: [
          { id: "p1", result: { ok: true, value: resolved } },
          { id: "p2", result: { ok: false, error: { code: "INVALID_STATE", message: "archived" } } },
        ],
        remaining: 0,
      },
    });
    expect(await approveAllPendingAction({})).toEqual({
      ok: true,
      approved: 1,
      failed: [{ id: "p2", error: { code: "INVALID_STATE", message: "archived" } }],
      remaining: 0,
    });
    expect(services.pending.approveAll).toHaveBeenCalledWith(user.id, USER, undefined);
  });
  it("rejects malformed ids", async () => {
    expect(await approvePendingAction({ id: 5 } as never)).toMatchObject({
      ok: false,
      error: { code: "BAD_INPUT" },
    });
    expect(await approvePendingAction({ id: "p1", editedData: [] } as never)).toMatchObject({
      ok: false,
      error: { code: "BAD_INPUT" },
    });
    expect(services.pending.approve).not.toHaveBeenCalled();
  });
});

describe("view override actions", () => {
  const viewResult = { view: {}, hasOverride: true, warnings: [] };
  it("save passes the override through to the service (which validates it)", async () => {
    services.views.saveOverride.mockResolvedValue({ ok: true, value: viewResult });
    const override = { collection: { default_layout: "table" } };
    expect(await saveViewOverrideAction({ packType: "recipes", override })).toEqual({ ok: true });
    expect(services.views.saveOverride).toHaveBeenCalledWith(user.id, "recipes", override);
    expect(revalidatePath).toHaveBeenCalledWith("/packs/recipes");
  });
  it("save maps invalid overrides", async () => {
    services.views.saveOverride.mockResolvedValue({
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        hint: "",
        errors: [{ path: "/collection/table", code: "invalid_view", message: "bad" }],
      },
    });
    expect(await saveViewOverrideAction({ packType: "recipes", override: {} })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_FAILED", fieldErrors: [{ path: "/collection/table", message: "bad" }] },
    });
  });
  it("reset", async () => {
    services.views.resetOverride.mockResolvedValue({
      ok: true,
      value: { ...viewResult, hasOverride: false },
    });
    expect(await resetViewOverrideAction({ packType: "recipes" })).toEqual({ ok: true });
    expect(await resetViewOverrideAction({ packType: "../x" })).toMatchObject({
      ok: false,
      error: { code: "BAD_INPUT" },
    });
    expect(services.views.resetOverride).toHaveBeenCalledTimes(1);
  });
});

describe("updatePackSettingsAction", () => {
  it("updates enabled / capture mode (null = pack default)", async () => {
    services.packSettings.update.mockResolvedValue({
      ok: true,
      value: { packType: "recipes", enabled: false, captureMode: "suggest" },
    });
    expect(
      await updatePackSettingsAction({ packType: "recipes", enabled: false, captureMode: null }),
    ).toEqual({
      ok: true,
      enabled: false,
      captureMode: "suggest",
    });
    expect(services.packSettings.update).toHaveBeenCalledWith(user.id, "recipes", {
      enabled: false,
      captureMode: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
  it("rejects unknown capture modes and maps UNKNOWN_PACK", async () => {
    expect(
      await updatePackSettingsAction({ packType: "recipes", captureMode: "yolo" } as never),
    ).toMatchObject({
      ok: false,
      error: { code: "BAD_INPUT" },
    });
    services.packSettings.update.mockResolvedValue({
      ok: false,
      error: { code: "UNKNOWN_PACK", packType: "nope", available: ["recipes"] },
    });
    expect(await updatePackSettingsAction({ packType: "nope" })).toEqual({
      ok: false,
      error: { code: "UNKNOWN_PACK", message: 'There is no pack called "nope".' },
    });
  });
});

describe("updateUserSettingsAction", () => {
  it("requires a user, parses input and makes exactly one service call", async () => {
    services.userSettings.update.mockResolvedValue({ ok: true, value: { allowChatApprovals: true } });
    expect(await updateUserSettingsAction({ allowChatApprovals: true })).toEqual({
      ok: true,
      allowChatApprovals: true,
    });
    expect(requireUser).toHaveBeenCalled();
    expect(services.userSettings.update).toHaveBeenCalledTimes(1);
    expect(services.userSettings.update).toHaveBeenCalledWith(user.id, { allowChatApprovals: true });
    expect(revalidatePath).toHaveBeenCalledWith("/settings");
  });

  it("rejects non-boolean / unknown keys without calling the service", async () => {
    for (const bad of [{ allowChatApprovals: "yes" }, { allowChatApprovals: true, extra: 1 }, {}]) {
      expect(await updateUserSettingsAction(bad as never)).toMatchObject({
        ok: false,
        error: { code: "BAD_INPUT" },
      });
    }
    expect(services.userSettings.update).not.toHaveBeenCalled();
  });

  it("maps a service error and does not revalidate", async () => {
    services.userSettings.update.mockResolvedValue({
      ok: false,
      error: { code: "VALIDATION_FAILED", errors: [], hint: "x" },
    });
    expect(await updateUserSettingsAction({ allowChatApprovals: false })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_FAILED" },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
