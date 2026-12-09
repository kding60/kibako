import { beforeEach, describe, expect, it } from "vitest";
import { formatReceipt, type ReceiptInput } from "../../src/index.ts";
import { ALICE, BOB, error, notesPack, setup, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe("ViewService", () => {
  it("getView returns the pack default without an override", async () => {
    expect(value(await t.views.getView(ALICE, "notes"))).toEqual({
      view: notesPack.view,
      hasOverride: false,
      warnings: [],
    });
    expect(error(await t.views.getView(ALICE, "nope")).code).toBe("UNKNOWN_PACK");
  });

  it("saveOverride merges, validates and stores; per tenant; reset goes back to default", async () => {
    const saved = value(
      await t.views.saveOverride(ALICE, "notes", { collection: { default_layout: "table" } }),
    );
    expect(saved.hasOverride).toBe(true);
    expect(saved.view.collection.default_layout).toBe("table");
    expect(saved.view.collection.cards).toEqual(notesPack.view.collection.cards);
    expect(value(await t.views.getView(ALICE, "notes")).view.collection.default_layout).toBe("table");
    expect(value(await t.views.getView(BOB, "notes")).hasOverride).toBe(false);
    expect(value(await t.views.resetOverride(ALICE, "notes")).hasOverride).toBe(false);
    expect(value(await t.views.getView(ALICE, "notes")).view).toEqual(notesPack.view);
  });

  it("rejects malformed overrides (unknown keys, bad values)", async () => {
    const e = error(await t.views.saveOverride(ALICE, "notes", { collection: { default_layout: "grid" } }));
    expect(e.code).toBe("VALIDATION_FAILED");
    const unknown = error(await t.views.saveOverride(ALICE, "notes", { colection: {} }));
    expect(unknown.code).toBe("VALIDATION_FAILED");
    expect(await t.as(ALICE, (r) => r.viewConfigs.get("notes"))).toBeNull();
  });

  it("lints field refs and type compatibility against the pack schema (spec 01 §3)", async () => {
    const missing = error(
      await t.views.saveOverride(ALICE, "notes", {
        collection: { table: { columns: [{ field: "data.colour" }] } },
      }),
    );
    expect(missing.code === "VALIDATION_FAILED" && missing.errors[0]).toMatchObject({
      path: "/collection/table/columns/0/field",
      code: "invalid_view",
      message: expect.stringContaining("data.colour"),
    });
    const wrongType = error(
      await t.views.saveOverride(ALICE, "notes", {
        collection: { table: { columns: [{ field: "data.title", renderer: "currency" }] } },
      }),
    );
    expect(wrongType.code === "VALIDATION_FAILED" && wrongType.errors[0]?.message).toContain(
      "must be a number",
    );
    const layoutWithoutSpec = error(
      await t.views.saveOverride(ALICE, "notes", { collection: { default_layout: "board" } }),
    );
    expect(layoutWithoutSpec.code).toBe("VALIDATION_FAILED");
    expect(await t.as(ALICE, (r) => r.viewConfigs.get("notes"))).toBeNull();
  });

  it("a stored override that no longer fits falls back to the default with warnings", async () => {
    await t.as(ALICE, (r) =>
      r.viewConfigs.upsert("notes", { collection: { table: { columns: [{ field: "data.gone" }] } } }),
    );
    const v = value(await t.views.getView(ALICE, "notes"));
    expect(v.view).toEqual(notesPack.view);
    expect(v.hasOverride).toBe(true);
    expect(v.warnings[0]?.message).toContain("data.gone");
  });
});

describe("PackSettingsService", () => {
  it("lists every pack with defaults; update is partial; null resets the capture mode", async () => {
    const { packs } = value(await t.packSettings.list(ALICE));
    expect(packs[1]).toEqual({
      packType: "drafts",
      displayName: "Drafts",
      description: expect.any(String),
      icon: "box",
      enabled: true,
      captureMode: "suggest",
      defaultCaptureMode: "suggest",
      captureModeOverridden: false,
    });
    expect(value(await t.packSettings.update(ALICE, "drafts", { captureMode: "auto" }))).toMatchObject({
      captureMode: "auto",
      enabled: true,
      captureModeOverridden: true,
    });
    expect(value(await t.packSettings.update(ALICE, "drafts", { enabled: false }))).toMatchObject({
      captureMode: "auto",
      enabled: false,
    });
    expect(value(await t.packSettings.update(ALICE, "drafts", { captureMode: null }))).toMatchObject({
      captureMode: "suggest",
      captureModeOverridden: false,
      enabled: false,
    });
    expect(value(await t.packSettings.list(BOB)).packs[1]?.enabled).toBe(true);
  });

  it("validates input and pack", async () => {
    expect(error(await t.packSettings.update(ALICE, "drafts", { captureMode: "yolo" as never })).code).toBe(
      "VALIDATION_FAILED",
    );
    expect(error(await t.packSettings.update(ALICE, "drafts", { enabled: "yes" as never })).code).toBe(
      "VALIDATION_FAILED",
    );
    expect(error(await t.packSettings.update(ALICE, "nope", { enabled: true })).code).toBe("UNKNOWN_PACK");
  });
});

describe("formatReceipt", () => {
  const url = "https://app.test/x";
  const cases: ReceiptInput[] = [
    { kind: "saved", pack: "Notes", title: "A", action: "created", revisionId: "rev-1", url },
    {
      kind: "saved",
      pack: "Notes",
      title: "A",
      action: "updated",
      changedFields: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"],
      revisionId: "rev-1",
      url,
    },
    { kind: "unchanged", pack: "Notes", title: "A", url },
    {
      kind: "staged",
      pack: "Notes",
      title: "A",
      operation: "update",
      changedFields: ["x"],
      pendingChangeId: "p-1",
      url,
    },
    {
      kind: "approved",
      pack: "Notes",
      title: "A",
      operation: "create",
      pendingChangeId: "p-1",
      revisionId: "rev-1",
      url,
    },
    { kind: "rejected", pack: "Notes", title: "A", operation: "archive", pendingChangeId: "p-1", url },
    {
      kind: "approved",
      pack: "Notes",
      title: "A",
      operation: "update",
      pendingChangeId: "p-2",
      url,
    },
    {
      kind: "alreadyReverted",
      pack: "Notes",
      title: "A",
      revertedOperation: "create",
      revertedAt: new Date("2026-01-01T14:02:33Z"),
      url,
    },
    {
      kind: "reverted",
      pack: "Notes",
      title: "A",
      revertedOperation: "update",
      revertedAt: new Date("2026-01-01T14:02:33Z"),
      revisionId: "rev-2",
      status: "active",
      url,
    },
  ];

  it.each(cases)("$kind: two lines, second carries the URL; ids included", (input) => {
    const lines = formatReceipt(input).split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(url);
    if ("revisionId" in input && input.revisionId) expect(lines[0]).toContain(input.revisionId);
    if ("pendingChangeId" in input) expect(lines[0]).toContain(input.pendingChangeId);
  });

  it("no-op approvals and no-op reverts never offer Undo", () => {
    expect(formatReceipt(cases[6] as ReceiptInput)).toBe(
      `Approved update of Notes › A (pending change p-2; no effective change).\nView: ${url}`,
    );
    expect(formatReceipt(cases[7] as ReceiptInput)).toBe(
      `Already in that state: Notes › A already matches its state before the create at 2026-01-01 14:02 UTC (nothing written).\nView: ${url}`,
    );
    expect(formatReceipt(cases[4] as ReceiptInput)).toContain("\nUndo/view: ");
  });

  it("collapses whitespace in user-supplied titles and caps lengths and field lists", () => {
    const r = formatReceipt({
      kind: "saved",
      pack: "Notes",
      title: `Line one\nline two\r\n${"x".repeat(200)}`,
      action: "updated",
      changedFields: Array.from({ length: 12 }, (_, i) => `f${i}`),
      revisionId: "rev",
      url,
    });
    expect(r.split("\n")).toHaveLength(2);
    expect(r).toContain("Notes › Line one line two x");
    expect(r).toContain("…");
    expect(r).toContain("f7, +4 more");
    expect(formatReceipt(cases[8] as ReceiptInput)).toContain(
      "Undid the update of Notes › A from 2026-01-01 14:02 UTC",
    );
    // The new revision id is the redo handle, and a revert of a revert is worded as a redo.
    expect(formatReceipt(cases[8] as ReceiptInput)).toContain(
      "To redo, call revert_record with revision_id rev-2.",
    );
    expect(
      formatReceipt({ ...(cases[8] as ReceiptInput & { kind: "reverted" }), revertedOperation: "revert" }),
    ).toMatch(/^Redid Notes › A: undid the undo from 2026-01-01 14:02 UTC \(revision rev-2\)/);
  });
});
