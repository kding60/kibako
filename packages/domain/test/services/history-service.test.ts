import { beforeEach, describe, expect, it } from "vitest";
import { MAX_NEWER_REVISIONS_LISTED } from "../../src/index.ts";
import { ALICE, agent, BOB, error, setup, snapshot, user, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const createNote = async (data: Record<string, unknown> = { title: "Pad Thai", tags: ["thai"] }) =>
  value(await t.records.upsert(ALICE, agent, { packType: "notes", data }));

const edit = async (recordId: string, data: Record<string, unknown>) =>
  value(await t.records.upsert(ALICE, user, { packType: "notes", id: recordId, data }));

const stored = (id: string) => t.as(ALICE, (r) => r.records.findById(id));

describe("HistoryService.revert", () => {
  it("reverting an update restores previousData and writes a revert revision", async () => {
    const { recordId } = await createNote();
    t.clock.set("2026-03-01T14:02:00.000Z");
    const upd = await edit(recordId, { title: "Pad See Ew", notes: "n" });
    const res = value(await t.history.revert(ALICE, agent, { recordId, revisionId: upd.revisionId }));
    expect(res).toMatchObject({
      recordId,
      revertedRevisionId: upd.revisionId,
      revisionId: expect.any(String),
      status: "active",
      url: `https://app.test/records/${recordId}/history`,
    });
    expect(res.receipt).toBe(
      `Undid the update of Notes › Pad Thai from 2026-03-01 14:02 UTC (revision ${res.revisionId}). To redo, call revert_record with revision_id ${res.revisionId}.\nHistory: https://app.test/records/${recordId}/history`,
    );
    expect((await stored(recordId))?.data).toEqual({
      title: "Pad Thai",
      tags: ["thai"],
      done: false,
      ingredients: [],
      events: [],
    });
    expect(await t.as(ALICE, (r) => r.revisions.findById(res.revisionId as string))).toMatchObject({
      operation: "revert",
      revertsRevisionId: upd.revisionId,
      actor: "agent",
      actorDetail: "claude-code",
      previousData: { title: "Pad See Ew", notes: "n" },
      newData: { title: "Pad Thai" },
    });
  });

  it("defaults to the latest revision; reverting the revert re-applies (redo)", async () => {
    const { recordId } = await createNote();
    await edit(recordId, { notes: "v2" });
    const undo = value(await t.history.revert(ALICE, user, { recordId }));
    expect((await stored(recordId))?.data.notes).toBeUndefined();
    const redo = value(await t.history.revert(ALICE, user, { recordId }));
    expect(redo.revertedRevisionId).toBe(undo.revisionId);
    expect((await stored(recordId))?.data.notes).toBe("v2");
    const ops = (await t.as(ALICE, (r) => r.revisions.listForRecord(recordId))).map((r) => r.operation);
    expect(ops).toEqual(["revert", "revert", "update", "create"]);
    // History / activity know what each revert undid: the second one undid the undo (= redo).
    const { items } = value(await t.history.list(ALICE, recordId));
    expect(items.map((r) => r.reverted?.operation ?? null)).toEqual(["revert", "update", null, null]);
    expect(items[0]?.reverted?.id).toBe(undo.revisionId);
    expect(redo.receipt).toMatch(/^Redid Notes › /);
    const activity = value(await t.history.recentActivity(ALICE, 1));
    expect(activity.items[0]?.reverted).toMatchObject({ id: undo.revisionId, operation: "revert" });
    // Even when the undone revision is outside the listed page, it is resolved by id.
    const latestOnly = value(await t.history.list(ALICE, recordId, { limit: 1 }));
    expect(latestOnly.items[0]?.reverted?.operation).toBe("revert");
  });

  it("reverting a create archives the record; reverting that restores it", async () => {
    const { recordId, revisionId } = await createNote();
    const res = value(await t.history.revert(ALICE, user, { recordId, revisionId }));
    expect(res.status).toBe("archived");
    expect(res.receipt).toContain("(now archived)");
    expect((await stored(recordId))?.status).toBe("archived");
    const back = value(await t.history.revert(ALICE, user, { recordId }));
    expect(back.status).toBe("active");
    expect((await stored(recordId))?.status).toBe("active");
    // Reverting a create of an already archived record is not a state change: a no-op.
    value(await t.records.archive(ALICE, user, recordId));
    const before = await snapshot(t.as, ALICE);
    const noop = value(await t.history.revert(ALICE, user, { recordId, revisionId, discardNewer: true }));
    expect(noop).toEqual({
      recordId,
      revertedRevisionId: revisionId,
      status: "archived",
      receipt: `Already in that state: Notes › Pad Thai already matches its state before the create at 2026-03-01 10:00 UTC (nothing written).\nView: https://app.test/records/${recordId}`,
      url: `https://app.test/records/${recordId}`,
    });
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });

  it("reverting an archive brings the record back", async () => {
    const { recordId } = await createNote();
    value(await t.records.archive(ALICE, user, recordId));
    expect(value(await t.history.revert(ALICE, user, { recordId })).status).toBe("active");
  });

  it("default target is the latest by seq, even for revisions written in one transaction", async () => {
    const id = "cccccccc-0000-4000-8000-000000000002";
    const second = await t.as(ALICE, async (r) => {
      await r.records.insert({
        id,
        packType: "notes",
        schemaVersion: 1,
        data: { title: "C" },
        searchText: "",
      });
      const base = {
        recordId: id,
        packType: "notes",
        schemaVersion: 1,
        previousStatus: "active" as const,
        newStatus: "active" as const,
        actor: "user" as const,
        actorDetail: null,
        revertsRevisionId: null,
      };
      await r.revisions.insert({
        ...base,
        operation: "update",
        previousData: { title: "A" },
        newData: { title: "B" },
      });
      return r.revisions.insert({
        ...base,
        operation: "update",
        previousData: { title: "B" },
        newData: { title: "C" },
      });
    });
    const res = value(await t.history.revert(ALICE, user, { recordId: id }));
    expect(res.revertedRevisionId).toBe(second.id);
    expect((await stored(id))?.data.title).toBe("B");
  });

  it("stale-undo guard: a non-latest revision → CONFLICT listing newer revisions, unless discardNewer", async () => {
    const { recordId } = await createNote();
    const first = await edit(recordId, { notes: "one" });
    t.clock.advance(60_000);
    const second = await edit(recordId, { rating: 4 });
    const before = await snapshot(t.as, ALICE);
    const e = error(await t.history.revert(ALICE, agent, { recordId, revisionId: first.revisionId }));
    expect(e).toEqual({
      code: "CONFLICT",
      message: expect.stringContaining("1 newer revision(s) would also be undone"),
      newerRevisions: [
        {
          id: second.revisionId,
          operation: "update",
          actor: "user",
          actorDetail: "dashboard",
          changedFields: ["rating"],
          approvedVia: null,
          createdAt: new Date("2026-03-01T10:01:00.000Z"),
        },
      ],
      newerCount: 1,
    });
    expect(await snapshot(t.as, ALICE)).toEqual(before);
    const res = value(
      await t.history.revert(ALICE, user, { recordId, revisionId: first.revisionId, discardNewer: true }),
    );
    expect(res.revertedRevisionId).toBe(first.revisionId);
    const data = (await stored(recordId))?.data;
    expect(data?.notes).toBeUndefined();
    expect(data?.rating).toBeUndefined();
  });

  it("a revision of another record or another tenant → NOT_FOUND; unknown record → NOT_FOUND", async () => {
    const a = await createNote({ title: "A" });
    const b = await createNote({ title: "B" });
    expect(
      error(await t.history.revert(ALICE, user, { recordId: a.recordId, revisionId: b.revisionId })),
    ).toEqual({
      code: "NOT_FOUND",
      id: b.revisionId,
    });
    const bobs = value(await t.records.upsert(BOB, user, { packType: "notes", data: { title: "Bob" } }));
    expect(
      error(await t.history.revert(ALICE, user, { recordId: a.recordId, revisionId: bobs.revisionId })).code,
    ).toBe("NOT_FOUND");
    expect(error(await t.history.revert(BOB, user, { recordId: a.recordId })).code).toBe("NOT_FOUND");
    expect((await stored(a.recordId))?.status).toBe("active");
  });

  it("staged-only changes cannot be reverted: NOT_FOUND lists the pending create", async () => {
    const staged = value(
      await t.records.upsert(ALICE, agent, { packType: "drafts", data: { title: "Idea" } }),
    );
    const e = error(await t.history.revert(ALICE, agent, { recordId: staged.recordId }));
    expect(e).toMatchObject({ code: "NOT_FOUND", pendingChanges: [{ id: staged.pendingChangeId }] });
  });

  it("agents cannot revert in a disabled pack; users can", async () => {
    const { recordId } = await createNote();
    value(await t.packSettings.update(ALICE, "notes", { enabled: false }));
    expect(error(await t.history.revert(ALICE, agent, { recordId })).code).toBe("PACK_DISABLED");
    expect(value(await t.history.revert(ALICE, user, { recordId })).status).toBe("archived");
  });

  it("restored data is upcast + re-validated; invalid → VALIDATION_FAILED and nothing written", async () => {
    const id = "cccccccc-0000-4000-8000-000000000003";
    await t.as(ALICE, async (r) => {
      await r.records.insert({
        id,
        packType: "legacy",
        schemaVersion: 2,
        data: { title: "New" },
        searchText: "",
      });
      await r.revisions.insert({
        recordId: id,
        packType: "legacy",
        operation: "update",
        schemaVersion: 1,
        previousData: { name: "Old" }, // v1 shape: upcast renames name → title
        newData: { title: "New" },
        previousStatus: "active",
        newStatus: "active",
        actor: "user",
        actorDetail: null,
        revertsRevisionId: null,
      });
    });
    value(await t.history.revert(ALICE, user, { recordId: id }));
    expect(await stored(id)).toMatchObject({ schemaVersion: 2, data: { title: "Old" } });

    const bad = "cccccccc-0000-4000-8000-000000000004";
    await t.as(ALICE, async (r) => {
      await r.records.insert({
        id: bad,
        packType: "notes",
        schemaVersion: 1,
        data: { title: "OK" },
        searchText: "",
      });
      await r.revisions.insert({
        recordId: bad,
        packType: "notes",
        operation: "update",
        schemaVersion: 1,
        previousData: { title: "OK", rating: 99 },
        newData: { title: "OK" },
        previousStatus: "active",
        newStatus: "active",
        actor: "user",
        actorDetail: null,
        revertsRevisionId: null,
      });
    });
    const before = await snapshot(t.as, ALICE);
    expect(error(await t.history.revert(ALICE, user, { recordId: bad })).code).toBe("VALIDATION_FAILED");
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });
});

describe("HistoryService.list / recentActivity", () => {
  it("lists revisions newest first with changedFields; activity spans records with titles", async () => {
    const a = await createNote({ title: "A" });
    await edit(a.recordId, { notes: "x", rating: 3 });
    const b = await createNote({ title: "B" });
    const { items } = value(await t.history.list(ALICE, a.recordId));
    expect(items.map((r) => [r.operation, r.changedFields])).toEqual([
      ["update", ["notes", "rating"]],
      ["create", ["title"]], // defaults (tags: [], done: false, …) are not listed for a create
    ]);
    expect(error(await t.history.list(BOB, a.recordId)).code).toBe("NOT_FOUND");
    const activity = value(await t.history.recentActivity(ALICE, 2));
    expect(activity.items.map((i) => [i.recordId, i.title, i.operation])).toEqual([
      [b.recordId, "B", "create"],
      [a.recordId, "A", "update"],
    ]);
    expect(value(await t.history.recentActivity(BOB)).items).toEqual([]);
  });
});

describe("HistoryService.revert by agents: never auto-destroy (ADR-8)", () => {
  const pendingOf = (recordId: string) => t.as(ALICE, (r) => r.pending.listPendingForRecord(recordId));

  it("revert of a create → staged archive (agent_archive); record stays active; idempotent; user approval archives", async () => {
    const { recordId, revisionId } = await createNote();
    const res = value(await t.history.revert(ALICE, agent, { recordId, revisionId }));
    expect(res).toEqual({
      recordId,
      revertedRevisionId: revisionId,
      status: "pending",
      pendingChangeId: expect.any(String),
      receipt: expect.stringContaining("Staged for review in Suggestions"),
      url: `https://app.test/suggestions#${res.pendingChangeId}`,
    });
    expect(res.revisionId).toBeUndefined();
    expect(res.receipt).toContain("archive of Notes › Pad Thai");
    expect((await stored(recordId))?.status).toBe("active");
    expect(await pendingOf(recordId)).toMatchObject([
      { id: res.pendingChangeId, operation: "archive", reason: "agent_archive", actorDetail: "claude-code" },
    ]);
    expect(await t.as(ALICE, (r) => r.revisions.listForRecord(recordId))).toHaveLength(1);
    // Asking again does not stage a duplicate.
    const again = value(await t.history.revert(ALICE, agent, { recordId }));
    expect(again.pendingChangeId).toBe(res.pendingChangeId);
    expect(await pendingOf(recordId)).toHaveLength(1);
    value(await t.pending.approve(ALICE, user, res.pendingChangeId as string));
    expect((await stored(recordId))?.status).toBe("archived");
  });

  it("revert of a restore (→ archived) is staged; revert of an archive (→ active, latest) is direct", async () => {
    const { recordId } = await createNote();
    value(await t.records.archive(ALICE, user, recordId));
    const undoArchive = value(await t.history.revert(ALICE, agent, { recordId }));
    expect(undoArchive).toMatchObject({ status: "active", revisionId: expect.any(String) });
    expect((await stored(recordId))?.status).toBe("active");
    value(await t.records.archive(ALICE, user, recordId));
    value(await t.records.restore(ALICE, user, recordId));
    const undoRestore = value(await t.history.revert(ALICE, agent, { recordId }));
    expect(undoRestore).toMatchObject({ status: "pending", pendingChangeId: expect.any(String) });
    expect((await stored(recordId))?.status).toBe("active");
  });

  it("discardNewer → staged update whose merge patch turns current data into the target; user approval yields it", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["thai"], macros: {} });
    const first = await edit(recordId, { notes: "one", macros: { calories: 450 } });
    await edit(recordId, { rating: 4, tags: ["thai", "noodles"] });
    const target = (await t.as(ALICE, (r) => r.revisions.findById(first.revisionId as string)))?.previousData;
    const before = await stored(recordId);
    const res = value(
      await t.history.revert(ALICE, agent, { recordId, revisionId: first.revisionId, discardNewer: true }),
    );
    expect(res).toMatchObject({ status: "pending", pendingChangeId: expect.any(String) });
    expect(res.revisionId).toBeUndefined();
    expect(res.receipt).toContain("update to Notes › Pad Thai (macros, notes, rating, tags)");
    expect(await stored(recordId)).toEqual(before);
    const [p] = await pendingOf(recordId);
    expect(p).toMatchObject({
      id: res.pendingChangeId,
      operation: "update",
      reason: "non_additive_update",
      schemaVersion: 1,
      payload: { notes: null, rating: null, tags: ["thai"], macros: { calories: null } },
    });
    const approved = value(await t.pending.approve(ALICE, user, res.pendingChangeId as string));
    expect(approved.revisionId).toEqual(expect.any(String));
    expect((await stored(recordId))?.data).toEqual(target);
  });

  it("discardNewer on an archived record (target active) → INVALID_STATE, nothing written; users may", async () => {
    const { recordId } = await createNote();
    const upd = await edit(recordId, { notes: "x" });
    value(await t.records.archive(ALICE, user, recordId));
    const before = await snapshot(t.as, ALICE);
    const e = error(
      await t.history.revert(ALICE, agent, { recordId, revisionId: upd.revisionId, discardNewer: true }),
    );
    expect(e).toMatchObject({ code: "INVALID_STATE", message: expect.stringContaining("archived") });
    expect(await snapshot(t.as, ALICE)).toEqual(before);
    const res = value(
      await t.history.revert(ALICE, user, { recordId, revisionId: upd.revisionId, discardNewer: true }),
    );
    expect(res.status).toBe("active");
    expect((await stored(recordId))?.data.notes).toBeUndefined();
  });

  it("a target that is archived AND has different data → INVALID_STATE for agents (direct for users)", async () => {
    const { recordId } = await createNote();
    await edit(recordId, { notes: "x" });
    value(await t.records.archive(ALICE, user, recordId));
    const restore = value(await t.records.restore(ALICE, user, recordId));
    await edit(recordId, { notes: "y" });
    const input = { recordId, revisionId: restore.revisionId, discardNewer: true };
    const before = await snapshot(t.as, ALICE);
    expect(error(await t.history.revert(ALICE, agent, input)).code).toBe("INVALID_STATE");
    expect(await snapshot(t.as, ALICE)).toEqual(before);
    expect(value(await t.history.revert(ALICE, user, input)).status).toBe("archived");
    expect(await stored(recordId)).toMatchObject({ status: "archived", data: { notes: "x" } });
  });

  it("a no-op revert (target state = current state) writes nothing, for agents and users", async () => {
    const { recordId } = await createNote();
    const add = await edit(recordId, { notes: "x" });
    await edit(recordId, { notes: null });
    const before = await snapshot(t.as, ALICE);
    for (const actor of [agent, user]) {
      const res = value(
        await t.history.revert(ALICE, actor, { recordId, revisionId: add.revisionId, discardNewer: true }),
      );
      expect(res).toEqual({
        recordId,
        revertedRevisionId: add.revisionId,
        status: "active",
        receipt: expect.stringMatching(/^Already in that state: Notes › Pad Thai .*\nView: /),
        url: `https://app.test/records/${recordId}`,
      });
    }
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });

  it("CONFLICT lists at most MAX_NEWER_REVISIONS_LISTED newer revisions; newerCount is the real total", async () => {
    const { recordId } = await createNote();
    const first = await edit(recordId, { rating: 1 });
    for (let i = 1; i <= 25; i++) await edit(recordId, { rating: 1 + (i % 5) });
    const e = error(await t.history.revert(ALICE, agent, { recordId, revisionId: first.revisionId }));
    if (e.code !== "CONFLICT") throw new Error(e.code);
    expect(e.newerCount).toBe(25);
    expect(e.newerRevisions).toHaveLength(MAX_NEWER_REVISIONS_LISTED);
    expect(e.message).toContain("25 newer revision(s)");
  });
});
