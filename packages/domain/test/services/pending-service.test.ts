import { beforeEach, describe, expect, it } from "vitest";
import { type Actor, APPROVE_ALL_CAP, CHAT_APPROVALS_DISABLED_MESSAGE } from "../../src/index.ts";
import { ALICE, agent, BOB, error, setup, snapshot, user, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const stageCreate = async (data: Record<string, unknown> = { title: "Idea", tags: ["a"] }) =>
  value(await t.records.upsert(ALICE, agent, { packType: "drafts", data }));

const createNote = async (data: Record<string, unknown> = { title: "Pad Thai", tags: ["thai"] }) =>
  value(await t.records.upsert(ALICE, agent, { packType: "notes", data }));

const BOB_PENDING = "dddddddd-0000-4000-8000-000000000001";

/** `n` staged creates in the drafts pack (one transaction, identical timestamps), oldest first. */
const stageMany = (n: number) =>
  t.as(ALICE, async (r) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await r.pending.insert({
        packType: "drafts",
        recordId: `eeeeeeee-0000-4000-8000-${String(i).padStart(12, "0")}`,
        operation: "create",
        payload: { title: `Draft ${i}` },
        schemaVersion: 1,
        reason: "capture_mode_suggest",
        actorDetail: "claude-code",
      });
      out.push(p.id);
    }
    return out;
  });

const stageUpdate = async (recordId: string, data: Record<string, unknown>) => {
  const res = value(await t.records.upsert(ALICE, agent, { packType: "notes", id: recordId, data }));
  expect(res.status).toBe("pending");
  return res.pendingChangeId as string;
};

describe("PendingService.list", () => {
  it("enriches create / update / archive with currentData, proposedData and diff", async () => {
    const create = await stageCreate();
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["thai"], macros: { calories: 500 } });
    const update = await stageUpdate(recordId, { tags: ["noodles"], macros: { calories: 450 } });
    const archive = value(await t.records.archive(ALICE, agent, recordId)).pendingChangeId;

    const { items } = value(await t.pending.list(ALICE, { status: "pending" }));
    expect(items.map((i) => i.id)).toEqual([archive, update, create.pendingChangeId]);

    const [a, u, c] = items;
    expect(c).toMatchObject({
      operation: "create",
      title: "Idea",
      currentData: null,
      proposedData: { title: "Idea", tags: ["a"], done: false, ingredients: [], events: [] },
    });
    // A create diff lists only filled-in fields — never the gate's empty defaults (no "removed" rows).
    expect(c?.diff).toEqual([
      { path: "/tags", before: null, after: ["a"] },
      { path: "/title", before: null, after: "Idea" },
    ]);

    expect(u).toMatchObject({
      operation: "update",
      title: "Pad Thai",
      currentData: { tags: ["thai"], macros: { calories: 500 } },
      proposedData: { title: "Pad Thai", tags: ["noodles"], macros: { calories: 450 } },
    });
    expect(u?.diff).toEqual([
      { path: "/macros/calories", before: 500, after: 450 },
      { path: "/tags", before: ["thai"], after: ["noodles"] },
    ]);

    expect(a).toMatchObject({
      operation: "archive",
      proposedData: null,
      diff: [],
      currentData: { title: "Pad Thai" },
    });
    expect(value(await t.pending.countPending(ALICE))).toBe(3);
    expect(value(await t.pending.list(BOB)).items).toEqual([]);
    expect(error(await t.pending.list(ALICE, { packType: "x" })).code).toBe("UNKNOWN_PACK");
  });
});

describe("PendingService.approve", () => {
  it("create: inserts with the pre-allocated id, revision attributed to the agent, marks approved", async () => {
    const staged = await stageCreate();
    const res = value(await t.pending.approve(ALICE, user, staged.pendingChangeId as string));
    expect(res).toMatchObject({
      pendingChangeId: staged.pendingChangeId,
      status: "approved",
      recordId: staged.recordId,
      revisionId: expect.any(String),
    });
    expect(res.receipt).toContain(
      `Approved create of Drafts › Idea (pending change ${staged.pendingChangeId}`,
    );
    expect(res.receipt).toContain(res.revisionId);
    await t.as(ALICE, async (r) => {
      expect((await r.records.findById(staged.recordId))?.data).toMatchObject({ title: "Idea", tags: ["a"] });
      expect(await r.revisions.latestForRecord(staged.recordId)).toMatchObject({
        id: res.revisionId,
        operation: "create",
        actor: "agent",
        actorDetail: "claude-code",
      });
      expect((await r.pending.findById(staged.pendingChangeId as string))?.status).toBe("approved");
    });
  });

  it("create with editedData saves the edited data instead", async () => {
    const staged = await stageCreate();
    value(
      await t.pending.approve(ALICE, user, staged.pendingChangeId as string, {
        editedData: { title: "Better" },
      }),
    );
    expect((await t.as(ALICE, (r) => r.records.findById(staged.recordId)))?.data.title).toBe("Better");
  });

  it("update re-merges the patch onto the CURRENT data (not the data at staging time)", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["thai"] });
    const pid = await stageUpdate(recordId, { tags: ["noodles"] });
    value(
      await t.records.upsert(ALICE, user, { packType: "notes", id: recordId, data: { notes: "user edit" } }),
    );
    const res = value(await t.pending.approve(ALICE, user, pid));
    expect(res.revisionId).toEqual(expect.any(String));
    const rec = await t.as(ALICE, (r) => r.records.findById(recordId));
    expect(rec?.data).toMatchObject({ title: "Pad Thai", tags: ["noodles"], notes: "user edit" });
    const rev = await t.as(ALICE, (r) => r.revisions.findById(res.revisionId as string));
    expect(rev).toMatchObject({ operation: "update", actor: "agent", previousData: { notes: "user edit" } });
  });

  it("update whose edited patch fails validation → marked failed with the errors, VALIDATION_FAILED, record untouched", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["a", "b"] });
    const pid = await stageUpdate(recordId, { tags: ["c"] });
    const e = error(await t.pending.approve(ALICE, user, pid, { editedData: { rating: 42 } }));
    expect(e.code).toBe("VALIDATION_FAILED");
    const p = await t.as(ALICE, (r) => r.pending.findById(pid));
    expect(p?.status).toBe("failed");
    expect(p?.failure).toMatchObject({ code: "VALIDATION_FAILED", errors: [{ path: "/rating" }] });
    expect((await t.as(ALICE, (r) => r.records.findById(recordId)))?.data.tags).toEqual(["a", "b"]);
    expect(await t.as(ALICE, (r) => r.revisions.listForRecord(recordId))).toHaveLength(1);
    // Failed is final.
    expect(error(await t.pending.approve(ALICE, user, pid)).code).toBe("INVALID_STATE");
  });

  it("update of an archived record → INVALID_STATE, the change stays pending", async () => {
    const { recordId } = await createNote();
    const pid = await stageUpdate(recordId, { tags: [] });
    value(await t.records.archive(ALICE, user, recordId));
    expect(error(await t.pending.approve(ALICE, user, pid)).code).toBe("INVALID_STATE");
    expect((await t.as(ALICE, (r) => r.pending.findById(pid)))?.status).toBe("pending");
  });

  it("update whose target is not visible to this tenant → marked failed + NOT_FOUND", async () => {
    const bobs = value(await t.records.upsert(BOB, user, { packType: "notes", data: { title: "Bob's" } }));
    const p = await t.as(ALICE, (r) =>
      r.pending.insert({
        packType: "notes",
        recordId: bobs.recordId,
        operation: "update",
        payload: { title: "pwned" },
        schemaVersion: 1,
        reason: "non_additive_update",
        actorDetail: "evil",
      }),
    );
    expect(error(await t.pending.approve(ALICE, user, p.id))).toEqual({
      code: "NOT_FOUND",
      id: bobs.recordId,
      pendingStatus: "failed",
    });
    expect((await t.as(ALICE, (r) => r.pending.findById(p.id)))?.status).toBe("failed");
    expect((await t.as(BOB, (r) => r.records.findById(bobs.recordId)))?.data.title).toBe("Bob's");
  });

  it("create whose pre-allocated id is already taken → CONFLICT, nothing written, still pending", async () => {
    const own = await createNote();
    const bobs = value(await t.records.upsert(BOB, user, { packType: "drafts", data: { title: "Bob's" } }));
    for (const recordId of [own.recordId, bobs.recordId]) {
      const p = await t.as(ALICE, (r) =>
        r.pending.insert({
          packType: "drafts",
          recordId,
          operation: "create",
          payload: { title: "Overwrite" },
          schemaVersion: 1,
          reason: "capture_mode_suggest",
          actorDetail: "x",
        }),
      );
      const before = await snapshot(t.as, ALICE);
      expect(error(await t.pending.approve(ALICE, user, p.id)).code).toBe("CONFLICT");
      expect(await snapshot(t.as, ALICE)).toEqual(before);
    }
    expect((await t.as(BOB, (r) => r.records.findById(bobs.recordId)))?.data.title).toBe("Bob's");
  });

  it("archive: archives + revision", async () => {
    const { recordId } = await createNote();
    const pid = value(await t.records.archive(ALICE, agent, recordId)).pendingChangeId as string;
    const res = value(await t.pending.approve(ALICE, user, pid));
    expect(res.revisionId).toEqual(expect.any(String));
    expect((await t.as(ALICE, (r) => r.records.findById(recordId)))?.status).toBe("archived");
    expect(await t.as(ALICE, (r) => r.revisions.findById(res.revisionId as string))).toMatchObject({
      operation: "archive",
      actor: "agent",
      newStatus: "archived",
    });
  });

  it("double approve / approve after reject → INVALID_STATE; unknown or foreign id → NOT_FOUND", async () => {
    const a = await stageCreate({ title: "A" });
    value(await t.pending.approve(ALICE, user, a.pendingChangeId as string));
    expect(error(await t.pending.approve(ALICE, user, a.pendingChangeId as string))).toMatchObject({
      code: "INVALID_STATE",
    });
    const b = await stageCreate({ title: "B" });
    value(await t.pending.reject(ALICE, b.pendingChangeId as string));
    expect(error(await t.pending.approve(ALICE, user, b.pendingChangeId as string)).code).toBe(
      "INVALID_STATE",
    );
    expect(error(await t.pending.reject(ALICE, b.pendingChangeId as string)).code).toBe("INVALID_STATE");
    const c = await stageCreate({ title: "C" });
    expect(error(await t.pending.approve(BOB, user, c.pendingChangeId as string))).toEqual({
      code: "NOT_FOUND",
      id: c.pendingChangeId,
    });
    expect(error(await t.pending.reject(BOB, c.pendingChangeId as string)).code).toBe("NOT_FOUND");
  });
});

describe("PendingService.reject / resolve / approveAll", () => {
  it("reject writes nothing to records and marks rejected", async () => {
    const staged = await stageCreate();
    const res = value(await t.pending.reject(ALICE, staged.pendingChangeId as string));
    expect(res).toMatchObject({ status: "rejected", recordId: staged.recordId });
    expect(res.receipt).toContain("Rejected create of Drafts › Idea");
    expect(await t.as(ALICE, (r) => r.records.findById(staged.recordId))).toBeNull();
    expect(await t.as(ALICE, (r) => r.revisions.listRecent())).toEqual([]);
  });

  it("resolve approve/reject; the resolver's actor detail is recorded as given", async () => {
    // resolve_pending runs with the MCP agent's actor: the only approval path that accepts it.
    const card: Actor = { kind: "agent", detail: "claude-ai via:app" };
    await t.as(ALICE, (r) => r.userSettings.update({ allowChatApprovals: true }));
    const a = await stageCreate({ title: "A" });
    const res = value(await t.pending.resolve(ALICE, card, a.pendingChangeId as string, "approve"));
    expect(res.status).toBe("approved");
    expect(await t.as(ALICE, (r) => r.revisions.findById(res.revisionId as string))).toMatchObject({
      actor: "agent",
      actorDetail: "claude-ai via:app",
      approvedVia: "chat",
    });
    const b = await stageCreate({ title: "B" });
    expect(value(await t.pending.resolve(ALICE, card, b.pendingChangeId as string, "reject")).status).toBe(
      "rejected",
    );
    // A resolve whose approval fails validation reports the failure and marks the change failed.
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["a"] });
    const pid = await stageUpdate(recordId, { tags: [], macros: { calories: 1 } });
    await t.as(ALICE, (r) =>
      r.records.update(recordId, { data: { title: "Pad Thai", tags: ["a"], rating: 99 } }),
    );
    expect(error(await t.pending.resolve(ALICE, card, pid, "approve"))).toMatchObject({
      code: "VALIDATION_FAILED",
      pendingStatus: "failed",
    });
    expect((await t.as(ALICE, (r) => r.pending.findById(pid)))?.status).toBe("failed");
    // Re-resolving reports the terminal status; an unknown id has none.
    expect(error(await t.pending.resolve(ALICE, card, pid, "reject"))).toMatchObject({
      code: "INVALID_STATE",
      pendingStatus: "failed",
    });
    expect(error(await t.pending.resolve(ALICE, card, BOB_PENDING, "approve"))).toEqual({
      code: "NOT_FOUND",
      id: BOB_PENDING,
    });
  });

  it("approveAll approves oldest first, so later patches re-merge on earlier ones", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["a"] });
    const first = await stageUpdate(recordId, { tags: ["b"] });
    const second = await stageUpdate(recordId, { title: "Pad See Ew" });
    const created = await stageCreate({ title: "Other" });
    const res = value(await t.pending.approveAll(ALICE, user, "notes"));
    expect(res.results.map((r) => [r.id, r.result.ok])).toEqual([
      [first, true],
      [second, true],
    ]);
    expect((await t.as(ALICE, (r) => r.records.findById(recordId)))?.data).toMatchObject({
      title: "Pad See Ew",
      tags: ["b"],
    });
    expect((await t.as(ALICE, (r) => r.pending.findById(created.pendingChangeId as string)))?.status).toBe(
      "pending",
    );
    expect(value(await t.pending.approveAll(ALICE, user))).toMatchObject({ results: [{}], remaining: 0 });
    expect(value(await t.pending.countPending(ALICE))).toBe(0);
  });

  it("approveAll pages oldest first across > 200 rows (insertion order, not createdAt)", async () => {
    const ids = await stageMany(450);
    const res = value(await t.pending.approveAll(ALICE, user, "drafts"));
    expect(res.remaining).toBe(0);
    expect(res.results.map((r) => r.id)).toEqual(ids);
    expect(res.results.every((r) => r.result.ok)).toBe(true);
    expect(value(await t.pending.countPending(ALICE))).toBe(0);
  });

  it("approveAll stops at APPROVE_ALL_CAP and reports the rest as remaining; stuck changes are attempted once", async () => {
    const { recordId } = await createNote();
    const stuck = await stageUpdate(recordId, { tags: [] });
    value(await t.records.archive(ALICE, user, recordId)); // → its approval is INVALID_STATE, stays pending
    const ids = await stageMany(APPROVE_ALL_CAP + 4);
    const res = value(await t.pending.approveAll(ALICE, user));
    expect(res.results).toHaveLength(APPROVE_ALL_CAP);
    expect(res.results[0]).toMatchObject({
      id: stuck,
      result: { ok: false, error: { code: "INVALID_STATE", pendingStatus: "pending" } },
    });
    expect(res.results.slice(1).map((r) => r.id)).toEqual(ids.slice(0, APPROVE_ALL_CAP - 1));
    expect(res.remaining).toBe(5);
    const next = value(await t.pending.approveAll(ALICE, user));
    expect(next.remaining).toBe(0);
    expect(next.results.map((r) => r.id)).toEqual([stuck, ...ids.slice(APPROVE_ALL_CAP - 1)]);
  });
});

describe("PendingService: only users approve (FORBIDDEN), resolve is the app-only exception", () => {
  it("approve / approveAll by an agent (or any non-user kind) → FORBIDDEN and nothing changes", async () => {
    const staged = await stageCreate();
    const before = await snapshot(t.as, ALICE);
    const bot = { kind: "bot", detail: "x" } as unknown as Actor;
    for (const actor of [agent, bot]) {
      expect(error(await t.pending.approve(ALICE, actor, staged.pendingChangeId as string))).toEqual({
        code: "FORBIDDEN",
        message: expect.stringContaining("Only the user"),
      });
      expect(error(await t.pending.approveAll(ALICE, actor)).code).toBe("FORBIDDEN");
    }
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });

  it("resolve (approve AND reject) → FORBIDDEN while the user has not opted in to chat approvals; nothing changes", async () => {
    const staged = await stageCreate();
    const before = await snapshot(t.as, ALICE);
    const card: Actor = { kind: "agent", detail: "claude-ai via:app" };
    for (const decision of ["approve", "reject"] as const) {
      expect(error(await t.pending.resolve(ALICE, card, staged.pendingChangeId as string, decision))).toEqual(
        {
          code: "FORBIDDEN",
          message: CHAT_APPROVALS_DISABLED_MESSAGE,
        },
      );
    }
    expect(await snapshot(t.as, ALICE)).toEqual(before);
    // Opt-in is per user: Alice enabling it does not enable it for Bob.
    value(await t.userSettings.update(ALICE, { allowChatApprovals: true }));
    expect(error(await t.pending.resolve(BOB, card, staged.pendingChangeId as string, "approve")).code).toBe(
      "FORBIDDEN",
    );
    expect(
      value(await t.pending.resolve(ALICE, card, staged.pendingChangeId as string, "approve")).status,
    ).toBe("approved");
    // …and turning it off again closes the path.
    const next = await stageCreate({ title: "Next" });
    value(await t.userSettings.update(ALICE, { allowChatApprovals: false }));
    expect(error(await t.pending.resolve(ALICE, card, next.pendingChangeId as string, "approve")).code).toBe(
      "FORBIDDEN",
    );
  });

  it("dashboard approvals mark the revision approvedVia 'dashboard' (approve and approveAll); direct writes have null", async () => {
    const one = await stageCreate({ title: "One" });
    const two = await stageCreate({ title: "Two" });
    const a = value(await t.pending.approve(ALICE, user, one.pendingChangeId as string));
    const all = value(await t.pending.approveAll(ALICE, user));
    const bRes = all.results[0]?.result;
    const direct = await createNote({ title: "Direct" });
    await t.as(ALICE, async (r) => {
      expect((await r.revisions.findById(a.revisionId as string))?.approvedVia).toBe("dashboard");
      expect(bRes?.ok && (await r.revisions.findById(bRes.value.revisionId as string))?.approvedVia).toBe(
        "dashboard",
      );
      expect((await r.revisions.findById(direct.revisionId as string))?.approvedVia).toBeNull();
    });
    expect(two.recordId).toBeDefined();
  });
});

describe("PendingService: failure signalling (pendingStatus)", () => {
  it("INVALID_STATE (archived target) and CONFLICT leave the change pending; unknown id has no pendingStatus", async () => {
    const { recordId } = await createNote();
    const pid = await stageUpdate(recordId, { tags: [] });
    value(await t.records.archive(ALICE, user, recordId));
    expect(error(await t.pending.approve(ALICE, user, pid))).toMatchObject({
      code: "INVALID_STATE",
      pendingStatus: "pending",
    });
    const own = await createNote({ title: "Taken" });
    const p = await t.as(ALICE, (r) =>
      r.pending.insert({
        packType: "drafts",
        recordId: own.recordId,
        operation: "create",
        payload: { title: "Overwrite" },
        schemaVersion: 1,
        reason: "capture_mode_suggest",
        actorDetail: "x",
      }),
    );
    expect(error(await t.pending.approve(ALICE, user, p.id))).toMatchObject({
      code: "CONFLICT",
      pendingStatus: "pending",
    });
    expect(error(await t.pending.approve(ALICE, user, BOB_PENDING))).toEqual({
      code: "NOT_FOUND",
      id: BOB_PENDING,
    });
    // reject via resolve of an already rejected change → INVALID_STATE with the terminal status
    value(await t.pending.reject(ALICE, p.id));
    await t.as(ALICE, (r) => r.userSettings.update({ allowChatApprovals: true }));
    expect(error(await t.pending.resolve(ALICE, agent, p.id, "reject"))).toMatchObject({
      code: "INVALID_STATE",
      pendingStatus: "rejected",
    });
  });

  it("approving with no effective change: receipt has no Undo link", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["a"] });
    const pid = await stageUpdate(recordId, { tags: [] });
    value(await t.records.upsert(ALICE, user, { packType: "notes", id: recordId, data: { tags: [] } }));
    const res = value(await t.pending.approve(ALICE, user, pid));
    expect(res.revisionId).toBeUndefined();
    expect(res.receipt).toBe(
      `Approved update of Notes › Pad Thai (pending change ${pid}; no effective change).\nView: https://app.test/records/${recordId}`,
    );
    expect(res.receipt).not.toContain("Undo");
  });
});

describe("PendingService: schema drift", () => {
  const stageLegacy = (operation: "create" | "update", recordId: string, payload: Record<string, unknown>) =>
    t.as(ALICE, (r) =>
      r.pending.insert({
        packType: "legacy",
        recordId,
        operation,
        payload,
        schemaVersion: 1,
        reason: "capture_mode_suggest",
        actorDetail: "old-agent",
      }),
    );

  it("an update staged against an older pack version is marked failed with a clear hint; editedData still works", async () => {
    const rec = value(await t.records.upsert(ALICE, user, { packType: "legacy", data: { title: "Now" } }));
    const p = await stageLegacy("update", rec.recordId, { name: "Renamed" });
    const [view] = value(await t.pending.list(ALICE, { status: "pending" })).items;
    expect(view).toMatchObject({ id: p.id, proposedData: null, diff: [] });
    const e = error(await t.pending.approve(ALICE, user, p.id));
    expect(e).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ code: "schema_version_changed", path: "" }],
      hint: expect.stringContaining("ask the agent to resubmit"),
      pendingStatus: "failed",
    });
    expect((await t.as(ALICE, (r) => r.records.findById(rec.recordId)))?.data.title).toBe("Now");

    const q = await stageLegacy("update", rec.recordId, { name: "Renamed" });
    value(await t.pending.approve(ALICE, user, q.id, { editedData: { title: "Edited" } }));
    expect((await t.as(ALICE, (r) => r.records.findById(rec.recordId)))?.data.title).toBe("Edited");
  });

  it("a create staged against an older version is upcast in the Inbox and on approval", async () => {
    const p = await stageLegacy("create", "cccccccc-0000-4000-8000-0000000000aa", { name: "Old" });
    const [view] = value(await t.pending.list(ALICE, { status: "pending" })).items;
    expect(view?.proposedData).toMatchObject({ title: "Old" });
    expect(view?.proposedData).not.toHaveProperty("name");
    expect(view?.title).toBe("Old");
    value(await t.pending.approve(ALICE, user, p.id));
    expect(
      (await t.as(ALICE, (r) => r.records.findById("cccccccc-0000-4000-8000-0000000000aa")))?.data,
    ).toMatchObject({ title: "Old" });
  });
});
