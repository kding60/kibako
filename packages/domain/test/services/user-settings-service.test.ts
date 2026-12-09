import { beforeEach, describe, expect, it } from "vitest";
import { ALICE, BOB, error, setup, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe("UserSettingsService", () => {
  it("defaults to allowChatApprovals: false", async () => {
    expect(value(await t.userSettings.get(ALICE))).toEqual({ allowChatApprovals: false });
  });

  it("update persists per user and returns the saved settings", async () => {
    expect(value(await t.userSettings.update(ALICE, { allowChatApprovals: true }))).toEqual({
      allowChatApprovals: true,
    });
    expect(value(await t.userSettings.get(ALICE))).toEqual({ allowChatApprovals: true });
    expect(value(await t.userSettings.get(BOB))).toEqual({ allowChatApprovals: false });
    expect(value(await t.userSettings.update(ALICE, {}))).toEqual({ allowChatApprovals: true });
    expect(value(await t.userSettings.update(ALICE, { allowChatApprovals: false }))).toEqual({
      allowChatApprovals: false,
    });
  });

  it("rejects a non-boolean with VALIDATION_FAILED and writes nothing", async () => {
    const bad = { allowChatApprovals: "yes" } as unknown as { allowChatApprovals: boolean };
    expect(error(await t.userSettings.update(ALICE, bad))).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "/allowChatApprovals", code: "invalid_type" }],
    });
    expect(value(await t.userSettings.get(ALICE))).toEqual({ allowChatApprovals: false });
  });
});
