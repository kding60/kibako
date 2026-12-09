import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser, revalidatePath, services, USER, user } from "./helpers";

vi.mock("@/lib/server/session", () => ({ requireUser: () => requireUser() }));
vi.mock("@/lib/server/container", () => ({ getServices: () => services }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

const { archiveRecordAction, createRecordAction, patchFieldAction, restoreRecordAction, updateRecordAction } =
  await import("@/lib/actions/records");

const write = {
  recordId: "r1",
  status: "active",
  revisionId: "rev1",
  changedFields: ["name"],
  receipt: "x",
  url: "u",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createRecordAction", () => {
  it("parses input, calls upsert once as the dashboard user, revalidates", async () => {
    services.records.upsert.mockResolvedValue({ ok: true, value: write });
    const res = await createRecordAction({ packType: "relationships", data: { name: "Sarah" } });
    expect(res).toEqual({ ok: true, recordId: "r1", status: "active" });
    expect(services.records.upsert).toHaveBeenCalledTimes(1);
    expect(services.records.upsert).toHaveBeenCalledWith(user.id, USER, {
      packType: "relationships",
      data: { name: "Sarah" },
      allowDuplicate: undefined,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("passes allowDuplicate through and maps DUPLICATE_CANDIDATE with candidates", async () => {
    services.records.upsert.mockResolvedValue({
      ok: false,
      error: { code: "DUPLICATE_CANDIDATE", candidates: [{ id: "r0", title: "Sarah Jenkins" }] },
    });
    const res = await createRecordAction({ packType: "relationships", data: { name: "Sarah Jenkins" } });
    expect(res).toEqual({
      ok: false,
      error: {
        code: "DUPLICATE_CANDIDATE",
        message: "“Sarah Jenkins” already exists.",
        candidates: [{ id: "r0", title: "Sarah Jenkins" }],
      },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    services.records.upsert.mockResolvedValue({ ok: true, value: write });
    await createRecordAction({
      packType: "relationships",
      data: { name: "Sarah Jenkins" },
      allowDuplicate: true,
    });
    expect(services.records.upsert).toHaveBeenLastCalledWith(
      user.id,
      USER,
      expect.objectContaining({ allowDuplicate: true }),
    );
  });

  it("maps VALIDATION_FAILED to field errors by JSON Pointer", async () => {
    services.records.upsert.mockResolvedValue({
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        hint: "h",
        errors: [
          { path: "/ingredients/0/quantity", code: "too_small", message: "Must be > 0" },
          { path: "/title", code: "too_small", message: "Required" },
        ],
      },
    });
    const res = await createRecordAction({ packType: "recipes", data: {} });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("VALIDATION_FAILED");
      expect(res.error.fieldErrors).toEqual([
        { path: "/ingredients/0/quantity", message: "Must be > 0" },
        { path: "/title", message: "Required" },
      ]);
    }
  });

  it.each([
    [{ packType: "Bad Pack", data: {} }],
    [{ packType: "recipes", data: [] }],
    [{ packType: "recipes", data: "x" }],
    [{ packType: "recipes", data: {}, extra: 1 }],
  ])("rejects malformed input %j without calling the service", async (input) => {
    const res = await createRecordAction(input as never);
    expect(res).toMatchObject({ ok: false, error: { code: "BAD_INPUT" } });
    expect(services.records.upsert).not.toHaveBeenCalled();
  });

  it("requires a session before anything else", async () => {
    requireUser.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    await expect(createRecordAction({ packType: "recipes", data: {} })).rejects.toThrow("NEXT_REDIRECT");
    expect(services.records.upsert).not.toHaveBeenCalled();
  });
});

describe("updateRecordAction", () => {
  it("sends the merge patch with the id", async () => {
    services.records.upsert.mockResolvedValue({ ok: true, value: write });
    const res = await updateRecordAction({ packType: "relationships", id: "r1", patch: { company: null } });
    expect(services.records.upsert).toHaveBeenCalledWith(user.id, USER, {
      packType: "relationships",
      id: "r1",
      data: { company: null },
    });
    expect(res).toEqual({ ok: true, recordId: "r1", revisionId: "rev1", changedFields: ["name"] });
  });
  it("maps INVALID_STATE (archived) to a message", async () => {
    services.records.upsert.mockResolvedValue({
      ok: false,
      error: { code: "INVALID_STATE", message: "archived" },
    });
    const res = await updateRecordAction({ packType: "relationships", id: "r1", patch: {} });
    expect(res).toEqual({ ok: false, error: { code: "INVALID_STATE", message: "archived" } });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("patchFieldAction", () => {
  it("calls patchField with positional args (bindable)", async () => {
    services.records.patchField.mockResolvedValue({ ok: true, value: write });
    const bound = patchFieldAction.bind(null, "r1");
    const res = await bound("data.gift_ideas", [{ idea: "x", purchased: true }]);
    expect(services.records.patchField).toHaveBeenCalledWith(user.id, USER, "r1", "data.gift_ideas", [
      { idea: "x", purchased: true },
    ]);
    expect(res).toEqual({ ok: true, revisionId: "rev1" });
    expect(revalidatePath).toHaveBeenCalled();
  });
  it.each([
    ["r1", "gift_ideas", true],
    ["r1", "data.items.0", true],
    ["r1", "data.Bad", true],
    ["", "data.a", true],
    ["r1", "data.a", undefined],
  ])("rejects (%j, %j, %j)", async (id, ref, value) => {
    const res = await patchFieldAction(id, ref, value);
    expect(res).toMatchObject({ ok: false, error: { code: "BAD_INPUT" } });
    expect(services.records.patchField).not.toHaveBeenCalled();
  });
});

describe("archive / restore", () => {
  it("archive maps success and NOT_FOUND", async () => {
    services.records.archive.mockResolvedValueOnce({
      ok: true,
      value: { recordId: "r1", status: "archived", revisionId: "rev2", receipt: "", url: "" },
    });
    expect(await archiveRecordAction({ id: "r1" })).toEqual({ ok: true, revisionId: "rev2" });
    services.records.archive.mockResolvedValueOnce({ ok: false, error: { code: "NOT_FOUND", id: "r1" } });
    expect(await archiveRecordAction({ id: "r1" })).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "This record no longer exists." },
    });
    expect(services.records.archive).toHaveBeenCalledWith(user.id, USER, "r1");
  });
  it("restore", async () => {
    services.records.restore.mockResolvedValue({
      ok: true,
      value: { recordId: "r1", status: "active", revisionId: "rev3", receipt: "", url: "" },
    });
    expect(await restoreRecordAction({ id: "r1" })).toEqual({ ok: true, revisionId: "rev3" });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
});
