import { beforeEach, describe, expect, it } from "vitest";
import { ALICE, APP_URL, agent, BOB, error, setup, snapshot, user, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const createNote = async (
  data: Record<string, unknown> = { title: "Pad Thai", tags: ["thai"] },
  by = agent,
) => value(await t.records.upsert(ALICE, by, { packType: "notes", data }));

describe("RecordService.getSchema", () => {
  it("lists packs with the effective base capture mode and enabled flag", async () => {
    await t.packSettings.update(ALICE, "notes", { captureMode: "explicit", enabled: false });
    const listing = value(await t.records.getSchema(ALICE));
    expect(listing.packs.map((p) => p.type)).toEqual(["notes", "drafts", "memos", "legacy"]);
    expect(listing.packs[0]).toEqual({
      type: "notes",
      displayName: "Notes",
      description: expect.any(String),
      icon: "box",
      captureMode: "explicit",
      enabled: false,
    });
    expect(listing.packs[1]).toMatchObject({ type: "drafts", captureMode: "suggest", enabled: true });
    // Settings are per tenant.
    expect(value(await t.records.getSchema(BOB)).packs[0]).toMatchObject({
      captureMode: "auto",
      enabled: true,
    });
  });

  it("returns one pack's contract (strict JSON Schema, skill, identity fields)", async () => {
    const s = value(await t.records.getSchema(ALICE, "drafts"));
    expect(s).toMatchObject({
      pack_type: "drafts",
      version: 1,
      capture_mode: "suggest",
      enabled: true,
      identity_fields: ["title"],
      title_field: "title",
      instructions: expect.stringContaining("Capture samples"),
    });
    expect(s.schema).toMatchObject({ type: "object", additionalProperties: false });
  });

  it("unknown pack → UNKNOWN_PACK with the available types", async () => {
    expect(error(await t.records.getSchema(ALICE, "nope"))).toEqual({
      code: "UNKNOWN_PACK",
      packType: "nope",
      available: ["notes", "drafts", "memos", "legacy"],
    });
  });
});

describe("RecordService.upsert — create", () => {
  it("auto: inserts the record with a server id + create revision, returns revisionId and receipt", async () => {
    const recordId = t.ids.peek();
    const res = await createNote({ title: "  Pad Thai ", tags: ["thai"] });
    expect(res).toMatchObject({
      recordId,
      status: "active",
      revisionId: expect.any(String),
      // Only filled-in fields: defaults (done: false, events: [], ingredients: []) are not listed.
      changedFields: ["tags", "title"],
      url: `https://app.test/records/${recordId}`,
    });
    expect(res.pendingChangeId).toBeUndefined();
    expect(res.receipt.split("\n")).toHaveLength(2);
    expect(res.receipt).toContain("Saved Notes › Pad Thai (created");
    expect(res.receipt).toContain(res.revisionId);
    expect(res.receipt).toContain(`https://app.test/records/${recordId}/history`);
    await t.as(ALICE, async (r) => {
      const rec = await r.records.findById(recordId);
      // Gate output persisted: trimmed, defaults applied, current schema version.
      expect(rec).toMatchObject({
        status: "active",
        schemaVersion: 1,
        data: { title: "Pad Thai", tags: ["thai"], done: false, ingredients: [], events: [] },
      });
      const revs = await r.revisions.listForRecord(recordId);
      expect(revs).toHaveLength(1);
      expect(revs[0]).toMatchObject({
        id: res.revisionId,
        operation: "create",
        previousData: null,
        newData: rec?.data,
        previousStatus: null,
        newStatus: "active",
        actor: "agent",
        actorDetail: "claude-code",
      });
      // searchText maintained.
      expect((await r.records.search({ text: "thai" })).map((x) => x.id)).toEqual([recordId]);
    });
  });

  it("suggest pack: stages a create with a pre-allocated record id and the validated payload", async () => {
    const recordId = t.ids.peek();
    const res = value(await t.records.upsert(ALICE, agent, { packType: "drafts", data: { title: "Idea" } }));
    expect(res).toMatchObject({ recordId, status: "pending", pendingChangeId: expect.any(String) });
    expect(res.revisionId).toBeUndefined();
    expect(res.url).toBe(`https://app.test/suggestions#${res.pendingChangeId}`);
    expect(res.receipt).toContain("Staged for review in Suggestions: https://app.test/suggestions#");
    expect(res.receipt).toContain(res.pendingChangeId);
    expect(res.receipt.split("\n")).toHaveLength(2);
    await t.as(ALICE, async (r) => {
      expect(await r.records.findById(recordId)).toBeNull();
      expect(await r.revisions.listRecent()).toEqual([]);
      const p = await r.pending.findById(res.pendingChangeId as string);
      expect(p).toMatchObject({
        recordId,
        operation: "create",
        reason: "capture_mode_suggest",
        actorDetail: "claude-code",
        schemaVersion: 1,
        payload: { title: "Idea", tags: [], done: false, ingredients: [], events: [] },
      });
    });
  });

  it("explicit pack: suggest (explicit_pack) unless the agent passes mode auto", async () => {
    const staged = value(await t.records.upsert(ALICE, agent, { packType: "memos", data: { title: "A" } }));
    expect(staged.status).toBe("pending");
    const p = await t.as(ALICE, (r) => r.pending.findById(staged.pendingChangeId as string));
    expect(p?.reason).toBe("explicit_pack");
    const direct = value(
      await t.records.upsert(ALICE, agent, { packType: "memos", data: { title: "B" }, mode: "auto" }),
    );
    expect(direct.status).toBe("active");
  });

  it("agents can tighten but not loosen: auto pack + mode suggest → pending; suggest pack + mode auto → pending", async () => {
    const a = value(
      await t.records.upsert(ALICE, agent, { packType: "notes", data: { title: "A" }, mode: "suggest" }),
    );
    expect(a.status).toBe("pending");
    const b = value(
      await t.records.upsert(ALICE, agent, { packType: "drafts", data: { title: "B" }, mode: "auto" }),
    );
    expect(b.status).toBe("pending");
  });

  it("the user's capture-mode setting overrides the pack default", async () => {
    await t.packSettings.update(ALICE, "notes", { captureMode: "suggest" });
    expect((await createNote()).status).toBe("pending");
    expect(
      value(await t.records.upsert(BOB, agent, { packType: "notes", data: { title: "X" } })).status,
    ).toBe("active");
  });

  it("user writes are always direct, even in a suggest pack", async () => {
    const res = value(await t.records.upsert(ALICE, user, { packType: "drafts", data: { title: "Mine" } }));
    expect(res.status).toBe("active");
    const rev = await t.as(ALICE, (r) => r.revisions.latestForRecord(res.recordId));
    expect(rev).toMatchObject({ actor: "user", actorDetail: "dashboard" });
  });

  it("dedup: identity match (case-insensitive, trimmed) → DUPLICATE_CANDIDATE; allowDuplicate creates", async () => {
    const first = await createNote({ title: "Pad Thai" });
    const before = await snapshot(t.as, ALICE);
    const dup = error(
      await t.records.upsert(ALICE, agent, { packType: "notes", data: { title: "  pad THAI" } }),
    );
    expect(dup).toEqual({
      code: "DUPLICATE_CANDIDATE",
      candidates: [{ id: first.recordId, title: "Pad Thai" }],
    });
    expect(await snapshot(t.as, ALICE)).toEqual(before);
    const forced = value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        data: { title: "pad thai" },
        allowDuplicate: true,
      }),
    );
    expect(forced.status).toBe("active");
    // Other packs / tenants / archived records are not duplicates.
    expect(
      value(await t.records.upsert(BOB, agent, { packType: "notes", data: { title: "Pad Thai" } })).status,
    ).toBe("active");
    value(await t.records.archive(ALICE, user, first.recordId));
    value(await t.records.archive(ALICE, user, forced.recordId));
    expect((await createNote({ title: "Pad Thai" })).status).toBe("active");
  });

  it("validation failure → VALIDATION_FAILED with JSON Pointers and a hint; nothing written", async () => {
    const e = error(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        data: { title: "", ingredients: [{ item: "rice", quantity: -1 }], tittle: "x" },
      }),
    );
    expect(e.code).toBe("VALIDATION_FAILED");
    if (e.code !== "VALIDATION_FAILED") return;
    expect(e.errors.map((x) => x.path)).toEqual(["/ingredients/0/quantity", "/title", "/tittle"]);
    expect(e.errors.find((x) => x.path === "/tittle")?.expected).toBe("did you mean 'title'?");
    expect(e.hint).toContain("get_schema('notes')");
    expect(await snapshot(t.as, ALICE)).toEqual({ records: [], revisions: [], pending: [] });
  });

  it("non-object data → VALIDATION_FAILED", async () => {
    const e = error(await t.records.upsert(ALICE, agent, { packType: "notes", data: [] as never }));
    expect(e.code).toBe("VALIDATION_FAILED");
  });

  it("unknown pack → UNKNOWN_PACK", async () => {
    expect(error(await t.records.upsert(ALICE, agent, { packType: "x", data: {} })).code).toBe(
      "UNKNOWN_PACK",
    );
  });
});

describe("RecordService.upsert — update", () => {
  it("additive agent update is applied: revision with previous/new data, changedFields, receipt", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["thai"] });
    const res = value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: recordId,
        data: { tags: ["thai", "noodles"], notes: "spicy" },
      }),
    );
    expect(res).toMatchObject({ recordId, status: "active", changedFields: ["notes", "tags"] });
    expect(res.receipt).toContain("(updated: notes, tags; revision ");
    const rev = await t.as(ALICE, (r) => r.revisions.findById(res.revisionId as string));
    expect(rev).toMatchObject({
      operation: "update",
      previousData: { title: "Pad Thai", tags: ["thai"] },
      newData: { title: "Pad Thai", tags: ["thai", "noodles"], notes: "spicy" },
      previousStatus: "active",
      newStatus: "active",
      actor: "agent",
    });
  });

  it("destructive agent update → pending (non_additive_update) with the patch as sent; record unchanged", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["thai"] });
    const res = value(
      await t.records.upsert(ALICE, agent, { packType: "notes", id: recordId, data: { tags: ["noodles"] } }),
    );
    expect(res).toMatchObject({ recordId, status: "pending", changedFields: ["tags"] });
    expect(res.revisionId).toBeUndefined();
    await t.as(ALICE, async (r) => {
      expect((await r.records.findById(recordId))?.data.tags).toEqual(["thai"]);
      expect(await r.pending.findById(res.pendingChangeId as string)).toMatchObject({
        operation: "update",
        reason: "non_additive_update",
        payload: { tags: ["noodles"] },
        schemaVersion: 1,
      });
    });
  });

  it("user destructive update is applied directly", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", tags: ["thai"] });
    const res = value(
      await t.records.upsert(ALICE, user, {
        packType: "notes",
        id: recordId,
        data: { tags: null, title: "Khao" },
      }),
    );
    expect(res).toMatchObject({ status: "active", changedFields: ["tags", "title"] });
    expect((await t.as(ALICE, (r) => r.records.findById(recordId)))?.data).toMatchObject({
      title: "Khao",
      tags: [],
    });
  });

  it("no-op update (incl. re-sent defaults) writes nothing and returns changedFields []", async () => {
    const { recordId } = await createNote({ title: "Pad Thai", ingredients: [{ item: "rice" }] });
    const before = await snapshot(t.as, ALICE);
    // The stored item is {item: "rice", have: false}: re-sending it without the default is not a removal.
    const res = value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: recordId,
        data: { title: "Pad Thai ", ingredients: [{ item: "rice" }] },
      }),
    );
    expect(res).toMatchObject({ recordId, status: "active", changedFields: [] });
    expect(res.revisionId).toBeUndefined();
    expect(res.receipt).toContain("No changes");
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });

  it("archived target → INVALID_STATE; other pack → PACK_MISMATCH; unknown/foreign id → NOT_FOUND", async () => {
    const { recordId } = await createNote();
    expect(
      error(await t.records.upsert(ALICE, agent, { packType: "drafts", id: recordId, data: { notes: "x" } })),
    ).toEqual({ code: "PACK_MISMATCH", id: recordId, expected: "drafts", actual: "notes" });
    expect(
      error(await t.records.upsert(BOB, user, { packType: "notes", id: recordId, data: { notes: "x" } })),
    ).toEqual({ code: "NOT_FOUND", id: recordId });
    value(await t.records.archive(ALICE, user, recordId));
    expect(
      error(await t.records.upsert(ALICE, user, { packType: "notes", id: recordId, data: { notes: "x" } }))
        .code,
    ).toBe("INVALID_STATE");
  });

  it("NOT_FOUND for a staged create's id lists the pending change", async () => {
    const staged = value(
      await t.records.upsert(ALICE, agent, { packType: "drafts", data: { title: "Idea" } }),
    );
    expect(
      error(
        await t.records.upsert(ALICE, agent, {
          packType: "drafts",
          id: staged.recordId,
          data: { notes: "x" },
        }),
      ),
    ).toEqual({
      code: "NOT_FOUND",
      id: staged.recordId,
      pendingChanges: [{ id: staged.pendingChangeId, operation: "create" }],
    });
  });

  it("validation failure and unsafe keys on update → VALIDATION_FAILED, nothing written", async () => {
    const { recordId } = await createNote();
    const before = await snapshot(t.as, ALICE);
    const bad = error(
      await t.records.upsert(ALICE, agent, { packType: "notes", id: recordId, data: { rating: 9 } }),
    );
    expect(bad.code === "VALIDATION_FAILED" && bad.errors[0]?.path).toBe("/rating");
    const unsafe = error(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: recordId,
        data: JSON.parse('{"macros": {"__proto__": {"x": 1}}}'),
      }),
    );
    expect(unsafe.code === "VALIDATION_FAILED" && unsafe.errors[0]).toMatchObject({
      path: "/macros/__proto__",
      code: "unsafe_key",
    });
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });

  it("upcasts legacy data on read and persists the new shape + schemaVersion on the next write", async () => {
    const id = "cccccccc-0000-4000-8000-000000000001";
    await t.as(ALICE, (r) =>
      r.records.insert({
        id,
        packType: "legacy",
        schemaVersion: 1,
        data: { name: "Old" },
        searchText: "Old",
      }),
    );
    const got = value(await t.records.get(ALICE, id));
    expect(got).toMatchObject({ schemaVersion: 2, title: "Old", data: { title: "Old" } });
    const res = value(await t.records.upsert(ALICE, user, { packType: "legacy", id, data: { notes: "n" } }));
    expect(res.changedFields).toEqual(["done", "events", "ingredients", "notes", "tags"]);
    const stored = await t.as(ALICE, (r) => r.records.findById(id));
    expect(stored).toMatchObject({ schemaVersion: 2, data: { title: "Old", notes: "n" } });
    expect(stored?.data).not.toHaveProperty("name");
    // The revision's previousData is the upcast data, at the revision's schemaVersion.
    const rev = await t.as(ALICE, (r) => r.revisions.findById(res.revisionId as string));
    expect(rev).toMatchObject({ schemaVersion: 2, previousData: { title: "Old" } });
  });
});

describe("RecordService — PACK_DISABLED", () => {
  it("blocks agent writes (create, update, archive) but not user writes or reads", async () => {
    const { recordId } = await createNote();
    value(await t.packSettings.update(ALICE, "notes", { enabled: false }));
    const disabled = { code: "PACK_DISABLED", packType: "notes" };
    expect(
      error(await t.records.upsert(ALICE, agent, { packType: "notes", data: { title: "New" } })),
    ).toEqual(disabled);
    expect(
      error(await t.records.upsert(ALICE, agent, { packType: "notes", id: recordId, data: { notes: "x" } })),
    ).toEqual(disabled);
    expect(error(await t.records.archive(ALICE, agent, recordId))).toEqual(disabled);
    expect(error(await t.records.patchField(ALICE, agent, recordId, "data.done", true))).toEqual(disabled);
    expect(value(await t.records.get(ALICE, recordId)).id).toBe(recordId);
    expect(
      value(await t.records.upsert(ALICE, user, { packType: "notes", id: recordId, data: { notes: "x" } }))
        .status,
    ).toBe("active");
    expect(
      value(await t.records.upsert(ALICE, user, { packType: "notes", data: { title: "Mine" } })).status,
    ).toBe("active");
  });
});

describe("RecordService.patchField", () => {
  it("turns a field ref into a merge patch and runs the update path", async () => {
    const { recordId } = await createNote();
    expect(value(await t.records.patchField(ALICE, user, recordId, "data.done", true)).changedFields).toEqual(
      ["done"],
    );
    value(await t.records.patchField(ALICE, user, recordId, "data.macros.calories", 450));
    expect((await t.as(ALICE, (r) => r.records.findById(recordId)))?.data).toMatchObject({
      done: true,
      macros: { calories: 450 },
    });
    // Agent toggle of a boolean is destructive → staged.
    expect(value(await t.records.patchField(ALICE, agent, recordId, "data.done", false)).status).toBe(
      "pending",
    );
  });

  it("rejects malformed or unsafe refs", async () => {
    const { recordId } = await createNote();
    for (const ref of ["done", "data.", "data.__proto__.x", "x.done"]) {
      expect(error(await t.records.patchField(ALICE, user, recordId, ref, true)).code).toBe(
        "VALIDATION_FAILED",
      );
    }
    expect(error(await t.records.patchField(ALICE, user, recordId, "data.nope", 1)).code).toBe(
      "VALIDATION_FAILED",
    );
  });
});

describe("RecordService.archive / restore", () => {
  it("agent archive is always staged (agent_archive) and idempotent", async () => {
    const { recordId } = await createNote();
    const a = value(await t.records.archive(ALICE, agent, recordId));
    expect(a).toMatchObject({ recordId, status: "pending", pendingChangeId: expect.any(String) });
    expect(a.receipt).toContain("Staged for review: archive of Notes › Pad Thai");
    const again = value(await t.records.archive(ALICE, agent, recordId));
    expect(again.pendingChangeId).toBe(a.pendingChangeId);
    const p = await t.as(ALICE, (r) => r.pending.listPendingForRecord(recordId));
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ operation: "archive", reason: "agent_archive", payload: null });
    expect((await t.as(ALICE, (r) => r.records.findById(recordId)))?.status).toBe("active");
  });

  it("user archive is direct with a revision; restore brings it back; invalid states rejected", async () => {
    const { recordId } = await createNote();
    const a = value(await t.records.archive(ALICE, user, recordId));
    expect(a).toMatchObject({ status: "archived", revisionId: expect.any(String) });
    expect(a.receipt).toContain("Saved Notes › Pad Thai (archived; revision");
    expect(error(await t.records.archive(ALICE, user, recordId)).code).toBe("INVALID_STATE");
    expect(error(await t.records.restore(ALICE, agent, recordId)).code).toBe("INVALID_STATE");
    const r = value(await t.records.restore(ALICE, user, recordId));
    expect(r).toMatchObject({ status: "active", revisionId: expect.any(String) });
    expect(error(await t.records.restore(ALICE, user, recordId)).code).toBe("INVALID_STATE");
    const revs = await t.as(ALICE, (x) => x.revisions.listForRecord(recordId));
    expect(revs.map((x) => [x.operation, x.previousStatus, x.newStatus])).toEqual([
      ["restore", "archived", "active"],
      ["archive", "active", "archived"],
      ["create", null, "active"],
    ]);
  });

  it("foreign ids → NOT_FOUND", async () => {
    const { recordId } = await createNote();
    expect(error(await t.records.archive(BOB, user, recordId))).toEqual({ code: "NOT_FOUND", id: recordId });
    expect(error(await t.records.restore(BOB, user, recordId))).toEqual({ code: "NOT_FOUND", id: recordId });
  });
});

describe("RecordService.get", () => {
  it("returns data, pending changes and the last 5 revisions with changed fields", async () => {
    const { recordId } = await createNote({ title: "Pad Thai" });
    for (let i = 1; i <= 6; i++) {
      t.clock.advance(1000);
      value(
        await t.records.upsert(ALICE, user, {
          packType: "notes",
          id: recordId,
          data: { rating: (i % 5) + 1 },
        }),
      );
    }
    value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: recordId,
        data: { title: "Pad See Ew" },
      }),
    );
    const got = value(await t.records.get(ALICE, recordId));
    expect(got).toMatchObject({ id: recordId, packType: "notes", title: "Pad Thai", status: "active" });
    expect(got.pendingChanges.map((p) => p.operation)).toEqual(["update"]);
    expect(got.recentRevisions).toHaveLength(5);
    expect(got.recentRevisions[0]).toEqual({
      id: expect.any(String),
      operation: "update",
      actor: "user",
      actorDetail: "dashboard",
      changedFields: ["rating"],
      approvedVia: null,
      createdAt: expect.any(Date),
    });
    expect(error(await t.records.get(BOB, recordId))).toEqual({ code: "NOT_FOUND", id: recordId });
  });
});

describe("RecordService.search / list / countsByPack", () => {
  beforeEach(async () => {
    await createNote({ title: "Pad Thai", tags: ["thai", "noodles"], rating: 5 });
    await createNote({ title: "Green curry", tags: ["thai"], rating: 4 });
    value(await t.records.upsert(ALICE, user, { packType: "drafts", data: { title: "Thai iced tea" } }));
  });

  it("lexical query (semanticQuery treated as text) with titles and scores", async () => {
    const res = value(await t.records.search(ALICE, { query: "curry" }));
    expect(res.records.map((r) => [r.title, r.packType])).toEqual([["Green curry", "notes"]]);
    expect(res.records[0]?.score).toBeGreaterThan(0);
    const sem = value(await t.records.search(ALICE, { semanticQuery: "thai" }));
    expect(sem.records).toHaveLength(3);
    const packOnly = value(await t.records.search(ALICE, { packType: "drafts", query: "thai" }));
    expect(packOnly.records.map((r) => r.title)).toEqual(["Thai iced tea"]);
  });

  it("filters on top-level keys (equality, array contains)", async () => {
    const res = value(await t.records.search(ALICE, { packType: "notes", filters: { tags: ["noodles"] } }));
    expect(res.records.map((r) => r.title)).toEqual(["Pad Thai"]);
    const r2 = value(await t.records.search(ALICE, { filters: { rating: 4 } }));
    expect(r2.records.map((r) => r.title)).toEqual(["Green curry"]);
  });

  it("filter keys must be top-level schema keys; values must be JSON scalars/arrays", async () => {
    const e = error(
      await t.records.search(ALICE, { packType: "notes", filters: { colour: "red", "macros.x": 1 } }),
    );
    expect(e.code === "VALIDATION_FAILED" && e.errors.map((x) => [x.path, x.code])).toEqual([
      ["/filters/colour", "unknown_filter"],
      ["/filters/macros.x", "unknown_filter"],
    ]);
    const v = error(await t.records.search(ALICE, { filters: { macros: { calories: 1 } } }));
    expect(v.code === "VALIDATION_FAILED" && v.errors[0]?.code).toBe("invalid_type");
    expect(error(await t.records.search(ALICE, { packType: "zzz" })).code).toBe("UNKNOWN_PACK");
  });

  it("archived records only with includeArchived", async () => {
    const hit = value(await t.records.search(ALICE, { query: "curry" })).records[0];
    value(await t.records.archive(ALICE, user, hit?.id as string));
    expect(value(await t.records.search(ALICE, { query: "curry" })).records).toEqual([]);
    const all = value(await t.records.search(ALICE, { query: "curry", includeArchived: true }));
    expect(all.records.map((r) => r.status)).toEqual(["archived"]);
  });

  it("list pages with cursors; invalid cursor → VALIDATION_FAILED; countsByPack", async () => {
    const page = value(await t.records.list(ALICE, { packType: "notes", limit: 1 }));
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    const next = value(await t.records.list(ALICE, { packType: "notes", cursor: page.nextCursor as string }));
    expect(next.items).toHaveLength(1);
    expect(error(await t.records.list(ALICE, { packType: "notes", cursor: "garbage" })).code).toBe(
      "VALIDATION_FAILED",
    );
    expect(value(await t.records.countsByPack(ALICE))).toEqual({ notes: 2, drafts: 1 });
    expect(value(await t.records.countsByPack(BOB))).toEqual({});
  });
});

describe("lost-update protection: read-modify-write paths read through lockById", () => {
  it("update, patchField, archive, restore, revert and approve lock the record", async () => {
    const { recordId } = await createNote();
    const staged = value(
      await t.records.upsert(ALICE, agent, { packType: "notes", id: recordId, data: { tags: ["x"] } }),
    );
    const cases: [string, () => Promise<unknown>][] = [
      [
        "update",
        () => t.records.upsert(ALICE, user, { packType: "notes", id: recordId, data: { notes: "n" } }),
      ],
      ["patchField", () => t.records.patchField(ALICE, user, recordId, "data.done", true)],
      ["approve", () => t.pending.approve(ALICE, user, staged.pendingChangeId as string)],
      ["revert", () => t.history.revert(ALICE, user, { recordId })],
      ["archive", () => t.records.archive(ALICE, user, recordId)],
      ["restore", () => t.records.restore(ALICE, user, recordId)],
    ];
    for (const [name, run] of cases) {
      t.uow.calls.length = 0;
      const res = (await run()) as { ok: boolean };
      expect(res.ok, name).toBe(true);
      const reads = t.uow.calls.filter((c) => c.id === recordId && c.method !== "update");
      expect(
        reads.map((c) => c.method),
        name,
      ).toEqual(["lockById"]);
    }
  });
});

describe("unexpected exceptions propagate", () => {
  it("an infra failure inside the UoW is not turned into a Result", async () => {
    const { createServices, createPackRegistry } = await import("../../src/index.ts");
    const boom = new Error("connection reset");
    const s = createServices({
      uow: { forTenant: () => Promise.reject(boom) },
      packs: createPackRegistry([]),
      clock: t.clock,
      ids: t.ids,
      appUrl: APP_URL,
    });
    await expect(s.records.countsByPack(ALICE)).rejects.toBe(boom);
  });
});
